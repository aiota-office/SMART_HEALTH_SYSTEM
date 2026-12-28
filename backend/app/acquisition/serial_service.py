"""USB serial acquisition (Arduino Mega -> this computer).

Accepts, line by line:
  * newline-delimited JSON readings, dispatched by their "sensor" field to the adapter registry;
  * the checksummed AIOTA frames ($AW1/$AS1/$AE1) used by the generic node firmware;
  * any other text (start-up banners, debug prints), which is logged and otherwise ignored.

The link reconnects automatically after a cable is pulled. It never substitutes other data: if the
sensor goes quiet the status becomes "stale" and the UI shows the reading as unavailable.
"""
import json
import logging
import math
import re
import threading
import time
from collections import deque
from datetime import datetime, timezone

import serial
from pydantic import ValidationError
from serial.tools import list_ports
from sqlalchemy import select

from ..core.config import get_settings
from ..core.db import SessionLocal
from ..models import Device
from . import adapters, ports as port_info, protocol, readings
from .hub import hub
from .ingest import ingestor

log = logging.getLogger("aiota.serial")
MOCK_PORT = "MOCK"
MOCK_EXG_PORT = "MOCK-EXG"
ARDUINO_VIDS = {0x2341, 0x2A03, 0x1A86, 0x0403, 0x10C4}  # Arduino, clones (CH340, FTDI, CP210x)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class MockSerial:
    """Stands in for a Mega running the MLX90614 JSON firmware. Its readings are labelled simulation."""

    def __init__(self, period: float = 1.0):
        self.period, self.n, self.closed = period, 0, False
        self.pending = [b"MLX90614 thermometer starting...\r\n", b"I2C OK, address 0x5A\r\n"]

    def readline(self) -> bytes:
        if self.pending:
            return self.pending.pop(0)
        time.sleep(self.period)
        self.n += 1
        surface = 34.0 + 0.4 * math.sin(self.n / 15) + 0.03 * math.sin(self.n * 2.3)
        lo, hi = surface - 0.06, surface + 0.06
        reading = {"sensor": "MLX90614", "ambient_c": round(27.5 + 0.2 * math.sin(self.n / 60), 2), "surface_c": round(surface, 2),
                   "surface_f": round(surface * 1.8 + 32, 2), "minimum_c": round(lo, 2), "maximum_c": round(hi, 2),
                   "variation_c": round(round(hi, 2) - round(lo, 2), 2), "stable": True, "warmed_up": self.n > 5, "samples": 20}
        return (json.dumps(reading) + "\r\n").encode()

    def write(self, data: bytes) -> int:
        return len(data)  # the mock ignores commands

    def close(self) -> None:
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


class MockEXGSerial:
    """Imitates the BioAmp EXG ESP32 board: answers mode/START/STOP and streams 100 ms frames. Labelled simulation."""

    RATES = {"ECG": 500, "EEG": 250, "EMG": 1000, "EOG": 250}

    def __init__(self):
        self.mode, self.running, self.seq, self.t = "NONE", False, 0, 0
        self.pending = [self._reply("status", "BOOT")]
        self.lock = threading.Lock()

    def _reply(self, kind: str, msg: str) -> bytes:
        obj = {"type": kind, "device_id": "SH-EXG-MOCK", "message": msg, "mode": self.mode, "running": self.running,
               "sample_rate_hz": self.RATES.get(self.mode, 0), "gpio": 34, "adc_bits": 12, "bluetooth_ready": False,
               "bluetooth_connected": False, "sampler_ready": True}
        return (json.dumps(obj, separators=(",", ":")) + "\n").encode()

    def write(self, data: bytes) -> int:
        cmd = data.decode(errors="replace").strip().upper()
        with self.lock:
            if cmd in self.RATES:
                self.mode, self.running = cmd, False
                self.pending.append(self._reply("ack", "MODE_SELECTED_SEND_START"))
            elif cmd == "START":
                if self.mode == "NONE":
                    self.pending.append(self._reply("error", "SELECT_MODE_FIRST"))
                else:
                    self.running = True
                    self.pending.append(self._reply("ack", "STARTED"))
            elif cmd == "STOP":
                self.running = False
                self.pending.append(self._reply("ack", "STOPPED"))
            else:
                self.pending.append(self._reply("status" if cmd == "STATUS" else "help" if cmd == "HELP" else "error",
                                                cmd if cmd in ("STATUS", "HELP") else "UNKNOWN_COMMAND"))
        return len(data)

    def readline(self) -> bytes:
        with self.lock:
            if self.pending:
                return self.pending.pop(0)
            running, mode = self.running, self.mode
        time.sleep(0.1)
        if not running:
            return b""
        rate = self.RATES[mode]
        n = rate // 10
        freq = {"ECG": 1.2, "EEG": 10.0, "EMG": 80.0, "EOG": 0.3}[mode]
        samples = []
        for i in range(n):
            x = (self.t + i) / rate
            v = 2048 + 300 * math.sin(2 * math.pi * freq * x) + 40 * math.sin(2 * math.pi * 50 * x)
            samples.append(int(min(4094, max(6, v))))
        self.t += n
        self.seq += 1
        obj = {"type": "measurement", "device_id": "SH-EXG-MOCK", "mode": mode, "sequence": self.seq, "timestamp_us": self.t * 1000000 // rate,
               "sample_rate_hz": rate, "sample_count": n, "adc_min": min(samples), "adc_max": max(samples),
               "adc_p2p": max(samples) - min(samples), "rail_samples": 0, "gpio": 34, "zero_samples": 0, "span_us": (n - 1) * 1000000 // rate,
               "missed_samples_est": 0, "queue_drops": 0, "calibration": "UNVALIDATED", "clinical_use": False, "samples": samples}
        return (json.dumps(obj, separators=(",", ":")) + "\n").encode()

    def close(self) -> None:
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def _device_state(obj: dict) -> bool | None:
    """Whether the board says it is streaming, from its status/ack messages (None if it does not say)."""
    if isinstance(obj.get("running"), bool):
        return obj["running"]
    for key in ("state", "mode"):
        if obj.get(key) == "STREAMING":
            return True
        if obj.get(key) == "IDLE":
            return False
    if obj.get("message") in ("STARTED", "ALREADY_RUNNING") or obj.get("event") == "STARTED":
        return True
    if obj.get("message") in ("STOPPED", "BT_DISCONNECTED_STOPPED", "MODE_SELECTED_SEND_START") or obj.get("event") in ("STOPPED", "COUNTERS_RESET", "READY"):
        return False
    if obj.get("type") == "ack" and obj.get("command") in ("START", "STOP"):
        return obj["command"] == "START"
    return None


WIFI_PREFIX = "tcp://"
_WIFI = re.compile(r"^tcp://([A-Za-z0-9.\-]{1,253}):(\d{2,5})$")


def _open_wifi(url: str):
    """A board on Wi-Fi serves the same JSON lines on a TCP port; pyserial's socket:// link reads it like a COM port."""
    m = _WIFI.match(url)
    if not m:
        raise ValueError("Wi-Fi address must look like tcp://192.168.1.50:3333")
    host, port = m.group(1), int(m.group(2))
    port_info.check_wifi_target(host, port)
    # pyserial's socket:// connect fails within about 5 s if the board is unreachable. Boards accept one
    # client at a time, so no separate reachability probe is made.
    link = serial.serial_for_url(f"socket://{host}:{port}", timeout=1, write_timeout=2)
    token = get_settings().wifi_token
    if token:
        link.write(f"AUTH {token}\n".encode("ascii"))
    return link


def _open_real(port: str, baud: int):
    if port == MOCK_PORT:
        return MockSerial()
    if port == MOCK_EXG_PORT:
        return MockEXGSerial()
    if port.startswith(WIFI_PREFIX):
        return _open_wifi(port)
    # write_timeout: a Bluetooth port whose board is off accepts the open but never the write.
    try:
        return serial.Serial(port, baud, timeout=1, write_timeout=2)
    except serial.SerialException as exc:
        # Windows often fails the first page of a Bluetooth board that has been idle; one retry is enough when the
        # board is on. A board that is off fails again after about 5 s.
        if not port_info.unreachable(exc):
            raise
        time.sleep(1)
        return serial.Serial(port, baud, timeout=1, write_timeout=2)


class SerialManager:
    def __init__(self, opener=_open_real, clock=time.monotonic, reconnect_delay: float = 2.0):
        self._opener = opener
        self._clock = clock
        self.reconnect_delay = reconnect_delay
        self.lock = threading.Lock()
        self.thread: threading.Thread | None = None
        self.stop_flag = threading.Event()
        self.raw: deque[dict] = deque(maxlen=300)
        self.port: str | None = None
        self.baud: int | None = None
        self.device_uid: str | None = None
        self.state = "disconnected"  # connected | reconnecting | disconnected
        self.error: str | None = None
        self.sensor: str | None = None
        self._last_valid_mono: float | None = None
        self._was_stale: bool | None = None
        self._block: dict[str, str] = {}
        self._link = None
        self._write_lock = threading.Lock()
        self.link: str | None = None  # usb | bluetooth | wifi | mock
        self.wifi_address: str | None = None  # announced by a board, e.g. tcp://192.168.1.50:3333
        self.wifi_status: dict | None = None  # the board's last {"type":"wifi_status"} report
        self.remote_device_id: str | None = None
        self.device_running: bool | None = None
        self.device_message: dict | None = None
        self.stats = self._empty_stats()

    @staticmethod
    def _empty_stats() -> dict:
        return {"lines": 0, "readings": 0, "frames": 0, "text_lines": 0, "errors": 0, "reconnects": 0,
                "last_received_at": None, "last_reading_at": None, "connected_at": None, "device_messages": 0, "commands_sent": 0}

    # ------------------------------------------------------------------ discovery
    @staticmethod
    def ports() -> list[dict]:
        out = sorted((port_info.describe(p) for p in list_ports.comports()),
                     key=lambda d: (port_info.ORDER.get(d["kind"], 9), d["port"]))
        if get_settings().mock_serial:
            for port, what in ((MOCK_PORT, "MLX90614"), (MOCK_EXG_PORT, "BioAmp EXG ESP32")):
                out.append({"port": port, "description": f"Simulated {what} test device (not a real sensor)", "manufacturer": "AIOTA",
                            "vid": None, "pid": None, "kind": "mock", "bt_address": None, "board_name": None,
                            "recommended": False, "likely_arduino": False, "label": f"{port} — simulated {what} (not a real sensor)"})
        return out

    @staticmethod
    def _link_kind(port: str) -> str:
        if port in (MOCK_PORT, MOCK_EXG_PORT):
            return "mock"
        if port.startswith(WIFI_PREFIX):
            return "wifi"
        try:
            info = next((p for p in list_ports.comports() if p.device == port), None)
        except OSError:
            info = None
        text = f"{getattr(info, 'description', '')} {getattr(info, 'hwid', '')}".lower()
        return "bluetooth" if "bluetooth" in text or "bthenum" in text else "usb"

    # ------------------------------------------------------------------ status
    @property
    def mode(self) -> str:
        return "simulation" if self.port in (MOCK_PORT, MOCK_EXG_PORT) else "hardware"

    def is_stale(self) -> bool:
        if self.state != "connected":
            return False
        if self._last_valid_mono is None:
            return self._clock() - (self._connected_mono or self._clock()) > get_settings().stale_after_seconds
        return self._clock() - self._last_valid_mono > get_settings().stale_after_seconds

    _connected_mono: float | None = None

    def status(self) -> dict:
        age = None if self._last_valid_mono is None else round(self._clock() - self._last_valid_mono, 1)
        return {"state": self.state, "transport": "usb", "link": self.link, "port": self.port, "baud": self.baud, "device_uid": self.device_uid,
                "sensor": self.sensor, "mode": self.mode if self.port else None, "stale": self.is_stale(),
                "seconds_since_reading": age, "error": self.error, "remote_device_id": self.remote_device_id,
                "device_running": self.device_running, "device_message": self.device_message, "wifi_address": self.wifi_address, "wifi_status": self.wifi_status,
                "commands": self.allowed_commands(), **self.stats}

    def allowed_commands(self) -> list[str]:
        adapter = adapters.find(self.sensor) if self.sensor else None
        return list(adapter.commands) if adapter else list(adapters.ALL_COMMANDS)

    def _publish_status(self) -> None:
        hub.publish_threadsafe({"type": "hardware_status", "status": self.status()})

    def _set_state(self, state: str) -> None:
        self.state = state
        if state == "connected":
            self._connected_mono = self._clock()
        self._publish_status()

    def check_stale(self) -> bool:
        stale = self.is_stale()
        if stale != self._was_stale:
            self._was_stale = stale
            self._publish_status()
        return stale

    # ------------------------------------------------------------------ parsing
    def _log(self, kind: str, text: str, detail: str = "") -> None:
        self.raw.append({"at": _now_iso(), "kind": kind, "text": text[:500], "detail": detail[:300]})

    def _invalid(self, text: str, reason: str) -> str:
        self.stats["errors"] += 1
        self._log("invalid", text, reason)
        return "invalid"

    def process_line(self, line: str) -> str:
        text = line.strip()
        if not text:
            return "empty"
        self.stats["lines"] += 1
        self.stats["last_received_at"] = _now_iso()
        if len(text) > 4096:
            return self._invalid(text, "Line too long")
        if text.startswith("{"):
            try:
                obj = json.loads(text)
            except json.JSONDecodeError as exc:
                return self._invalid(text, f"Invalid or incomplete JSON: {exc.msg}")
            if not isinstance(obj, dict):
                return self._invalid(text, "JSON is not an object")
            adapter = adapters.find_for(obj)
            if isinstance(obj.get("device_id"), str):
                self.remote_device_id = obj["device_id"][:64]
            running = _device_state(obj)
            if obj.get("type") == "measurement" and adapter is not None:
                running = True
            if running is not None and running != self.device_running:
                self.device_running = running
                self._publish_status()
            if adapter is not None and adapter.is_reading(obj):
                if adapter.model is None:
                    return self._invalid(text, f"{adapter.sensor} adapter is planned but not implemented")
                return self._accept(adapter, obj, text)
            if obj.get("type") == "measurement" or (adapter is None and not ({"type", "error", "commands", "message"} & obj.keys())):
                return self._invalid(text, f"Unknown sensor {obj.get('sensor') or obj.get('device_id')!r}")
            # Boot, status, ack, help and error messages from the board: logged, not readings.
            if adapter is not None and self.sensor != adapter.sensor:
                self.sensor = adapter.sensor
            if obj.get("type") in ("wifi", "wifi_status") and isinstance(obj.get("ip"), str) and re.fullmatch(r"[0-9.]{7,15}", obj["ip"]):
                self.wifi_address = f"{WIFI_PREFIX}{obj['ip']}:{int(obj.get('port', 3333))}"
            if obj.get("type") == "wifi_status":
                self.wifi_status = {k: obj.get(k) for k in ("configured", "ssid", "connected", "ip", "port", "token_required")}
            self.stats["device_messages"] += 1
            self.device_message = {k: obj[k] for k in ("type", "message", "event", "state", "command", "error", "result", "mode") if k in obj}
            error = obj.get("type") == "error" or "error" in obj or obj.get("ok") is False
            self._log("message", text, "device reported an error" if error else "")
            self._publish_status()
            return "message"
        if text.startswith("$"):
            try:
                frame = protocol.parse_frame(text)
            except protocol.FrameError as exc:
                return self._invalid(text, str(exc))
            self.stats["frames"] += 1
            self._log("frame", text)
            ingestor.handle(frame["kind"], frame["message"], "serial")
            return "frame"
        # Human-readable "Label : value" blocks separated by dashed lines (status-print firmware).
        if re.fullmatch(r"[-=_]{5,}", text):
            block, self._block = self._block, {}
            self.stats["text_lines"] += 1
            self._log("text", text)
            for adapter in adapters.ADAPTERS.values():
                obj = adapter.from_text_block(block) if block else None
                if obj is not None:
                    return self._accept(adapter, obj, "text block -> " + json.dumps(obj))
            return "text"
        pair = re.fullmatch(r"([A-Za-z][A-Za-z0-9 ()/]*?)\s*:\s*(.+)", text)
        if pair:
            key, value = pair.group(1).strip(), pair.group(2).strip()
            unit = value.split()[-1].upper() if len(value.split()) > 1 else ""
            if key == "Surface Temperature" and unit in ("C", "F"):
                key = f"{key} {unit}"  # the block prints this label twice, once per unit
            self._block[key] = value
            if len(self._block) > 40:
                self._block = {}
        self.stats["text_lines"] += 1
        self._log("text", text)
        return "text"

    def _accept(self, adapter, obj: dict, text: str) -> str:
        try:
            reading = adapter.parse(obj)
        except ValidationError as exc:
            first = exc.errors()[0]
            where = ".".join(str(x) for x in first.get("loc", ())) or "reading"
            return self._invalid(text, f"{where}: {first.get('msg', 'invalid')}")
        self.stats["readings"] += 1
        self.stats["last_reading_at"] = self.stats["last_received_at"]
        self._last_valid_mono = self._clock()
        if self.sensor != adapter.sensor:
            self.sensor = adapter.sensor
            self._publish_status()
        self._log("reading", text)
        readings.accept(adapter, reading, device_id=self.device_uid or "usb-unknown", mode=self.mode)
        self.check_stale()
        return "reading"

    # ------------------------------------------------------------------ connection
    def _ensure_device(self) -> None:
        with SessionLocal() as db:
            if not db.scalar(select(Device.id).where(Device.device_uid == self.device_uid)):
                name = "Simulated USB test device" if self.mode == "simulation" else f"Serial node ({self.port})"
                db.add(Device(device_uid=self.device_uid, name=name, controller="Simulated" if self.mode == "simulation" else "ATmega2560",
                              connection="serial", group_name="USB", capabilities=[]))
                db.commit()

    def connect(self, port: str, baud: int) -> dict:
        """Opens the port once synchronously so the caller gets an immediate error, then reads in a thread."""
        self.disconnect()
        link = self._opener(port, baud)  # raises SerialException / OSError
        self.port, self.baud = port, baud
        self.link = self._link_kind(port)
        prefix = {"wifi": "wifi-", "bluetooth": "bt-"}.get(self.link, "usb-")
        self.device_uid = (prefix + re.sub(r"[^a-z0-9]+", "-", port.lower().removeprefix(WIFI_PREFIX)).strip("-"))[:64]
        self.error, self.sensor, self._last_valid_mono, self._was_stale, self._block = None, None, None, None, {}
        self.remote_device_id = self.device_running = self.device_message = self.wifi_address = self.wifi_status = None
        self.stats = self._empty_stats()
        self.stats["connected_at"] = _now_iso()
        self._ensure_device()
        self.stop_flag.clear()
        self._set_state("connected")
        self.thread = threading.Thread(target=self._run, args=(link,), daemon=True, name="aiota-serial")
        self.thread.start()
        return self.status()

    def _run(self, link) -> None:
        while not self.stop_flag.is_set():
            try:
                self._link = link
                if self.state != "connected":
                    self._set_state("connected")
                last_push = 0.0
                while not self.stop_flag.is_set():
                    raw = link.readline()
                    if raw:
                        self.process_line(raw.decode("utf-8", errors="replace"))
                    self.check_stale()
                    if self._clock() - last_push >= 2.0:  # keep counters on screen current
                        last_push = self._clock()
                        self._publish_status()
                    readings.history.flush_if_due()
            except (serial.SerialException, OSError) as exc:
                self.error = str(exc)
                log.warning("Serial link lost on %s: %s", self.port, exc)
            finally:
                # A board often hangs up right after a command (or while one is being sent). Wait for any write in
                # progress before closing: pyserial's links fail with TypeError when closed under a write.
                with self._write_lock:
                    self._link = None
                    try:
                        link.close()
                    except (serial.SerialException, OSError):
                        pass
            if self.stop_flag.is_set():
                break
            self.stats["reconnects"] += 1
            self._set_state("reconnecting")
            link = None
            while link is None and not self.stop_flag.wait(self.reconnect_delay):
                try:
                    link = self._opener(self.port, self.baud)
                except (serial.SerialException, OSError) as exc:
                    self.error = str(exc)
        readings.history.flush()

    def send_command(self, command: str) -> dict:
        """Sends one whitelisted command line (e.g. START, STOP, EEG) to the connected board."""
        cmd = command.strip().upper()
        adapter = adapters.find(self.sensor) if self.sensor else None
        if adapter is not None and not adapter.commands:
            raise ValueError(f"{adapter.sensor} does not accept commands")
        if cmd not in self.allowed_commands():
            raise ValueError(f"Command {cmd!r} is not allowed for this device")
        with self._write_lock:
            link = self._link  # read under the lock: the reader thread clears it, under the same lock, before closing
            if self.state != "connected" or link is None or not hasattr(link, "write"):
                raise RuntimeError("No device is connected")
            link.write((cmd + "\n").encode("ascii"))
            if hasattr(link, "flush"):
                link.flush()
        self.stats["commands_sent"] += 1
        self._log("command", cmd)
        return self.status()

    def wifi_setup(self, action: str, ssid: str = "", password: str = "", token: str = "") -> dict:
        """Stores (or clears, or queries) the board's Wi-Fi network over USB, using aiota_wifi.h's WIFI: commands.

        Every line is at most 29 characters, so it fits each sketch's command buffer. The password and token are
        hex-encoded on the wire and never written to the raw log.
        """
        if self.link != "usb":
            raise RuntimeError("Wi-Fi setup needs the board connected by USB")
        if action == "status":
            lines = [("WIFI:STATUS", "WIFI:STATUS")]
        elif action == "clear":
            lines = [("WIFI:CLEAR", "WIFI:CLEAR")]
        else:
            lines = [("WIFI:BEGIN", "WIFI:BEGIN")]
            for tag, value, secret in (("S", ssid, False), ("P", password, True), ("T", token, True)):
                raw = value.encode("utf-8")
                for i in range(0, len(raw), 11):
                    chunk = raw[i:i + 11].hex().upper()
                    lines.append((f"WIFI:{tag}:{chunk}", f"WIFI:{tag}:{'*' * len(chunk) if secret else chunk}"))
            lines.append(("WIFI:SAVE", "WIFI:SAVE"))
        with self._write_lock:
            link = self._link
            if self.state != "connected" or link is None or not hasattr(link, "write"):
                raise RuntimeError("No device is connected")
            for line, _ in lines:
                link.write((line + "\n").encode("ascii"))
                if hasattr(link, "flush"):
                    link.flush()
                time.sleep(0.05)  # the sketches read a few characters per loop; keep lines apart
        for _, shown in lines:
            self._log("command", shown)
        self.stats["commands_sent"] += len(lines)
        return self.status()

    def disconnect(self) -> dict:
        if self.device_running and self._link is not None:
            try:  # leave the board idle, like the bench plot scripts do on exit
                self.send_command("STOP")
            except (ValueError, RuntimeError, serial.SerialException, OSError):
                pass
        self.stop_flag.set()
        if self.thread:
            self.thread.join(timeout=3)
            self.thread = None
        if self.state != "disconnected":
            self._set_state("disconnected")
        return self.status()

    # Backwards-compatible names used by older endpoints.
    def start(self, port: str, baud: int) -> dict:
        return self.connect(port, baud)

    def stop(self) -> dict:
        return self.disconnect()

    @property
    def legacy_state(self) -> dict:
        return {"running": self.state != "disconnected", "port": self.port, "baud": self.baud,
                "frames": self.stats["frames"] + self.stats["readings"], "bad_frames": self.stats["errors"], "error": self.error}


serial_service = SerialManager()
