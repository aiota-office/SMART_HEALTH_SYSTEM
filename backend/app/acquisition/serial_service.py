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
from . import adapters, protocol, readings
from .hub import hub
from .ingest import ingestor

log = logging.getLogger("aiota.serial")
MOCK_PORT = "MOCK"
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

    def close(self) -> None:
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def _open_real(port: str, baud: int):
    if port == MOCK_PORT:
        return MockSerial()
    return serial.Serial(port, baud, timeout=1)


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
        self.stats = self._empty_stats()

    @staticmethod
    def _empty_stats() -> dict:
        return {"lines": 0, "readings": 0, "frames": 0, "text_lines": 0, "errors": 0, "reconnects": 0,
                "last_received_at": None, "last_reading_at": None, "connected_at": None}

    # ------------------------------------------------------------------ discovery
    @staticmethod
    def ports() -> list[dict]:
        out = []
        for p in list_ports.comports():
            out.append({"port": p.device, "description": p.description or "", "manufacturer": p.manufacturer or "",
                        "vid": p.vid, "pid": p.pid, "likely_arduino": p.vid in ARDUINO_VIDS or "arduino" in (p.description or "").lower()})
        if get_settings().mock_serial:
            out.append({"port": MOCK_PORT, "description": "Simulated MLX90614 test device (not a real sensor)",
                        "manufacturer": "AIOTA", "vid": None, "pid": None, "likely_arduino": False})
        return out

    # ------------------------------------------------------------------ status
    @property
    def mode(self) -> str:
        return "simulation" if self.port == MOCK_PORT else "hardware"

    def is_stale(self) -> bool:
        if self.state != "connected":
            return False
        if self._last_valid_mono is None:
            return self._clock() - (self._connected_mono or self._clock()) > get_settings().stale_after_seconds
        return self._clock() - self._last_valid_mono > get_settings().stale_after_seconds

    _connected_mono: float | None = None

    def status(self) -> dict:
        age = None if self._last_valid_mono is None else round(self._clock() - self._last_valid_mono, 1)
        return {"state": self.state, "transport": "usb", "port": self.port, "baud": self.baud, "device_uid": self.device_uid,
                "sensor": self.sensor, "mode": self.mode if self.port else None, "stale": self.is_stale(),
                "seconds_since_reading": age, "error": self.error, **self.stats}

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
            adapter = adapters.find(obj.get("sensor"))
            if adapter is None:
                return self._invalid(text, f"Unknown sensor {obj.get('sensor')!r}")
            if adapter.model is None:
                return self._invalid(text, f"{adapter.sensor} adapter is planned but not implemented")
            return self._accept(adapter, obj, text)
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
                name = "Simulated USB test device" if self.port == MOCK_PORT else f"USB serial node ({self.port})"
                db.add(Device(device_uid=self.device_uid, name=name, controller="Simulated" if self.port == MOCK_PORT else "ATmega2560",
                              connection="serial", group_name="USB", capabilities=[]))
                db.commit()

    def connect(self, port: str, baud: int) -> dict:
        """Opens the port once synchronously so the caller gets an immediate error, then reads in a thread."""
        self.disconnect()
        link = self._opener(port, baud)  # raises SerialException / OSError
        self.port, self.baud = port, baud
        self.device_uid = "usb-" + re.sub(r"[^a-z0-9]+", "-", port.lower()).strip("-")
        self.error, self.sensor, self._last_valid_mono, self._was_stale, self._block = None, None, None, None, {}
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
                with link:
                    if self.state != "connected":
                        self._set_state("connected")
                    while not self.stop_flag.is_set():
                        raw = link.readline()
                        if raw:
                            self.process_line(raw.decode("utf-8", errors="replace"))
                        self.check_stale()
                        readings.history.flush_if_due()
            except (serial.SerialException, OSError) as exc:
                self.error = str(exc)
                log.warning("Serial link lost on %s: %s", self.port, exc)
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

    def disconnect(self) -> dict:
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
