"""ESP32 biosignal boards (ECG, EMG, GSR, BioAmp EXG): exact line formats from the user's firmware."""
import json
import time

import pytest

from app.acquisition import adapters
from app.acquisition.serial_service import SerialManager

API = "/api/v1"
ECG_RAW = [2010, 2032, 2101, 2390, 2011, 1985, 1990, 2000, 2003, 2007, 2010, 2012, 2015, 2016, 2014,
           2012, 2010, 2009, 2008, 2007, 2006, 2005, 2004, 2003, 2002]


def ecg_line(**over) -> str:
    """As printed by ECG.ino emitBatch()."""
    lo, hi = min(ECG_RAW), max(ECG_RAW)
    obj = {"schema_version": "1.0", "type": "measurement", "device_id": "SH-ECG-001", "sensor": "DFROBOT_SEN0213",
           "sequence": 7, "uptime_ms": 12345, "bluetooth_connected": False, "sampling_hz_nominal": 250,
           "sampling_hz_observed": 249.87, "samples": 25, "missed_samples_total": 0,
           "measurements": {"adc_min": lo, "adc_max": hi, "adc_mean": round(sum(ECG_RAW) / 25, 2), "adc_p2p": hi - lo,
                            "rail_samples": 0, "adc_input_v_last_est": 1.6230, "sensor_output_v_last_est": 1.9801,
                            "heart_rate_bpm": None, "ecg_adc": ECG_RAW},
           "status": "RAW_ACQUISITION", "measurement_valid": False, "calibration": "UNVALIDATED", "clinical_use": False}
    obj.update(over)
    return json.dumps(obj, separators=(",", ":"))


EMG_LINE = ('{"type":"measurement","device_id":"SH-EMG-001","firmware":"4.1","mode":"RAW_ADC","sequence":3,"uptime_ms":5000,"gpio":35,'
            '"measurements":{"adc_avg":1843.21,"adc_min":1702,"adc_max":1990,"adc_p2p":288,"ac_rms_adc":41.37,"input_voltage_v":1.5120},'
            '"samples":100,"rail_samples":0,"window_sampling_hz":905.3,"bluetooth_connected":true,"status":"RAW_ACQUISITION",'
            '"measurement_valid":false,"calibration":"UNVALIDATED","clinical_use":false}')
GSR_LINE = ('{"type":"measurement","device_id":"SH-GSR-001","sensor":"GROVE_GSR","gpio":34,"sequence":12,"uptime_ms":8800,"samples":50,'
            '"gsr_adc":2210.46,"adc_min":2190,"adc_max":2236,"adc_p2p":46,"sensor_output_v":1.8934,"attenuation_db":11,'
            '"rail_samples":0,"status":"RAW_ACQUISITION","bluetooth_connected":false,"calibration":"UNVALIDATED","clinical_use":false}')
GSR_BELOW = GSR_LINE.replace('"sensor_output_v":1.8934', '"sensor_output_v":null').replace("RAW_ACQUISITION", "BELOW_RANGE")


def exg_line(mode="EEG", rate=250, **over) -> str:
    n = rate // 10
    samples = [1800 + (i * 37) % 400 for i in range(n)]
    obj = {"type": "measurement", "device_id": "SH-EXG-001", "mode": mode, "sequence": 4, "timestamp_us": 1234567,
           "sample_rate_hz": rate, "sample_count": n, "adc_min": min(samples), "adc_max": max(samples),
           "adc_p2p": max(samples) - min(samples), "rail_samples": 0, "gpio": 34, "zero_samples": 0, "span_us": 96000,
           "missed_samples_est": 0, "queue_drops": 0, "calibration": "UNVALIDATED", "clinical_use": False, "samples": samples}
    obj.update(over)
    return json.dumps(obj, separators=(",", ":"))


class RecordingSerial:
    """Fake port that records written commands."""

    def __init__(self, lines=()):
        self.lines = [l.encode() + b"\n" for l in lines]
        self.written: list[bytes] = []

    def readline(self):
        if self.lines:
            return self.lines.pop(0)
        time.sleep(0.02)
        return b""

    def write(self, data):
        self.written.append(data)
        return len(data)

    def flush(self):
        pass

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def manager(port="COM80"):
    m = SerialManager(opener=lambda *a: RecordingSerial())
    m.port, m.device_uid = port, f"usb-{port.lower()}"
    return m


# ------------------------------------------------------------------ parsing each board
@pytest.mark.parametrize("line,sensor,channel,fs,n", [
    (ecg_line(), "DFROBOT_ECG", "ECG", 250, 25),
    (EMG_LINE, "GROVE_EMG", "EMG_RMS", 4.0, 1),
    (GSR_LINE, "GROVE_GSR", "GSR", 5.0, 1),
    (exg_line("ECG", 500), "BIOAMP_EXG", "ECG", 500, 50),
    (exg_line("EEG", 250), "BIOAMP_EXG", "EEG", 250, 25),
    (exg_line("EMG", 1000), "BIOAMP_EXG", "EMG", 1000, 100),
    (exg_line("EOG", 250), "BIOAMP_EXG", "EOG", 250, 25),
])
def test_board_lines_become_readings_and_waveforms(line, sensor, channel, fs, n):
    obj = json.loads(line)
    adapter = adapters.find_for(obj)
    assert adapter.sensor == sensor
    msgs = adapter.messages(adapter.parse(obj), device_id="usb-com1", mode="hardware",
                            received_at=__import__("datetime").datetime(2026, 12, 24), seq=1)
    wave = next(m for m in msgs if m["type"] == "waveform")
    assert (wave["channel"], wave["fs"], len(wave["samples"]), wave["mode"]) == (channel, fs, n, "hardware")
    reading = next(m for m in msgs if m["type"] == "sensor_reading")
    assert "samples" not in reading["data"] or not isinstance(reading["data"]["samples"], list)  # arrays stay out of history
    assert "ecg_adc" not in reading["data"].get("measurements", {})


@pytest.mark.parametrize("bad", [
    ecg_line(samples=24),                                            # count does not match the array
    ecg_line(measurements={**json.loads(ecg_line())["measurements"], "adc_max": 4000}),
    exg_line("EMG", 250),                                            # wrong rate for the mode
    exg_line("EEG", 250, adc_p2p=5),
    exg_line("EEG", 250, sample_count=24),
    EMG_LINE.replace('"adc_p2p":288', '"adc_p2p":10'),
    EMG_LINE.replace('"mode":"RAW_ADC"', '"mode":"BOGUS"'),
    GSR_LINE.replace('"attenuation_db":11', '"attenuation_db":6'),
    GSR_LINE.replace('"gsr_adc":2210.46', '"gsr_adc":5000'),
])
def test_inconsistent_board_lines_are_rejected(bad):
    m = manager()
    assert m.process_line(bad) == "invalid"
    assert m.stats["errors"] == 1


def test_gsr_out_of_range_window_is_kept_without_volts(client):
    m = manager("COM81")
    assert m.process_line(GSR_BELOW) == "reading"
    entry = [r for r in m.raw if r["kind"] == "reading"][-1]
    assert '"sensor_output_v": null' in entry["text"] or '"sensor_output_v":null' in entry["text"]


def test_emg_resistor_test_is_not_plotted():
    adapter = adapters.find("GROVE_EMG")
    obj = json.loads(EMG_LINE.replace('"mode":"RAW_ADC"', '"mode":"RESISTOR_TEST"'))
    msgs = adapter.messages(adapter.parse(obj), device_id="x", mode="hardware",
                            received_at=__import__("datetime").datetime(2026, 12, 24), seq=1)
    assert [m["type"] for m in msgs] == ["sensor_reading"]


# ------------------------------------------------------------------ device messages and state
@pytest.mark.parametrize("line,running", [
    ('{"schema_version":"1.0","type":"boot","device_id":"SH-ECG-001","mode":"IDLE","bluetooth_start_requested":true,"next_command":"HELP"}', False),
    ('{"schema_version":"1.0","type":"ack","device_id":"SH-ECG-001","command":"START","ok":true,"state":"STREAMING"}', True),
    ('{"type":"status","device_id":"SH-EMG-001","firmware":"4.1","event":"STARTED","gpio":35,"running":true,"test_mode":false,"bluetooth_connected":false,"sequence":0}', True),
    ('{"type":"status","device_id":"SH-GSR-001","gpio":34,"attenuation_db":11,"running":false,"bluetooth_connected":false}', False),
    ('{"type":"ack","device_id":"SH-EXG-001","message":"MODE_SELECTED_SEND_START","mode":"EEG","running":false,"sample_rate_hz":250,"gpio":34,"adc_bits":12,"bluetooth_ready":true,"bluetooth_connected":false,"sampler_ready":true}', False),
    ('{"type":"ack","device_id":"SH-EXG-001","message":"STARTED","mode":"EEG","running":true,"sample_rate_hz":250,"gpio":34,"adc_bits":12,"bluetooth_ready":true,"bluetooth_connected":false,"sampler_ready":true}', True),
])
def test_device_messages_set_identity_and_state(line, running):
    m = manager()
    assert m.process_line(line) == "message"
    s = m.status()
    assert s["device_running"] is running and s["remote_device_id"].startswith("SH-")
    assert s["errors"] == 0 and s["device_messages"] == 1 and s["sensor"] in {"DFROBOT_ECG", "GROVE_EMG", "GROVE_GSR", "BIOAMP_EXG"}


def test_untyped_device_replies_are_messages_not_errors():
    m = manager()
    assert m.process_line('{"commands":["STATUS","READ","START","STOP","RESET","HELP","TEST"],"TEST":"resistor divider only"}') == "message"
    assert m.process_line('{"error":"INVALID_COMMAND"}') == "message"
    assert m.stats["errors"] == 0
    assert m.process_line('{"type":"measurement","device_id":"SH-XYZ-001"}') == "invalid"


# ------------------------------------------------------------------ commands
def test_commands_are_whitelisted_per_board():
    port = RecordingSerial([])
    m = SerialManager(opener=lambda *a: port)
    m.connect("COM82", 115200)
    try:
        assert time.sleep(0.1) is None
        m.process_line('{"type":"status","device_id":"SH-EXG-001","message":"BOOT","mode":"NONE","running":false,"sample_rate_hz":0,"gpio":34,"adc_bits":12,"bluetooth_ready":true,"bluetooth_connected":false,"sampler_ready":true}')
        assert m.status()["commands"] == ["ECG", "EEG", "EMG", "EOG", "START", "STOP", "STATUS", "HELP"]
        m.send_command("eeg")
        m.send_command("START")
        assert port.written[-2:] == [b"EEG\n", b"START\n"]
        for forbidden in ("TEST", "LOOP25", "DIAG", "PIN35", "RESET"):   # RESET is not an EXG command
            with pytest.raises(ValueError):
                m.send_command(forbidden)
        m.process_line(exg_line())                                    # now streaming
        assert m.status()["device_running"] is True
    finally:
        m.disconnect()
    assert port.written[-1] == b"STOP\n"                              # disconnect leaves the board idle


def test_command_api(client, auth):
    assert client.post(f"{API}/hardware/command", headers=auth("student"), json={"command": "START"}).status_code in (409, 422)
    assert client.post(f"{API}/hardware/command", headers=auth("demo"), json={"command": "START"}).status_code == 403
    assert client.post(f"{API}/hardware/command", headers=auth("student"), json={"command": "START; rm"}).status_code == 422
    names = {a["sensor"]: a for a in client.get(f"{API}/hardware/adapters", headers=auth("student")).json()}
    assert "TEST" not in names["GROVE_EMG"]["commands"] and "LOOP25" not in names["GROVE_GSR"]["commands"]


def test_websocket_carries_hardware_only_emg_rms_channel(client, auth):
    from app.acquisition.serial_service import serial_service

    token = auth("student")["Authorization"].split()[1]
    serial_service.port, serial_service.device_uid = "COM83", "usb-com83"
    try:
        with client.websocket_connect(f"{API}/ws/live") as ws:
            ws.send_json({"action": "auth", "token": token})
            ws.receive_json(), ws.receive_json()
            ws.send_json({"action": "subscribe", "channels": ["EMG_RMS"]})
            ws.send_json({"action": "mode", "mode": "hardware"})
            while ws.receive_json()["type"] != "mode":
                pass
            assert serial_service.process_line(EMG_LINE) == "reading"
            for _ in range(40):
                m = ws.receive_json()
                if m["type"] == "waveform":
                    assert m["channel"] == "EMG_RMS" and m["samples"] == [41.37] and m["mode"] == "hardware"
                    break
            else:
                pytest.fail("no EMG_RMS waveform")
    finally:
        serial_service.port = serial_service.device_uid = None


def test_mock_exg_board_follows_commands_and_is_simulation():
    from app.acquisition.serial_service import MOCK_EXG_PORT, MockEXGSerial

    m = SerialManager(opener=lambda *a: MockEXGSerial())
    m.connect(MOCK_EXG_PORT, 115200)
    try:
        assert wait(lambda: m.status()["remote_device_id"] == "SH-EXG-MOCK")
        m.send_command("EOG")
        m.send_command("START")
        assert wait(lambda: m.stats["readings"] >= 2)
        assert m.mode == "simulation" and m.status()["device_running"] is True
    finally:
        m.disconnect()


def wait(cond, timeout=5.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.02)
    return False


def test_unreachable_bluetooth_board_times_out_cleanly(client, auth):
    import serial as pyserial
    from app.acquisition.serial_service import serial_service

    class DeadLink(RecordingSerial):
        def write(self, data):
            raise pyserial.SerialTimeoutException("Write timeout")

    original = serial_service._opener
    serial_service._opener = lambda *a: DeadLink()
    try:
        assert client.post(f"{API}/hardware/connect", headers=auth("student"), json={"port": "COM77", "baud": 115200}).status_code == 200
        time.sleep(0.1)
        r = client.post(f"{API}/hardware/command", headers=auth("student"), json={"command": "STATUS"})
        assert r.status_code == 504 and "powered on" in r.json()["detail"]
    finally:
        serial_service.disconnect()
        serial_service._opener = original


# ------------------------------------------------------------------ port labelling and Wi-Fi
class _Port:
    def __init__(self, device, description, hwid, vid=None):
        self.device, self.description, self.hwid, self.vid, self.pid, self.manufacturer = device, description, hwid, vid, None, ""


def test_ports_are_classified(monkeypatch):
    from app.acquisition import ports

    monkeypatch.setattr(ports, "bluetooth_names", lambda: {"383e516f7152": "SH-EXG-001"})
    usb = ports.describe(_Port("COM3", "Silicon Labs CP210x USB to UART Bridge (COM3)", "USB VID:PID=10C4:EA60", vid=0x10C4))
    out = ports.describe(_Port("COM16", "Standard Serial over Bluetooth link (COM16)",
                               r"BTHENUM\{00001101-0000-1000-8000-00805F9B34FB}_LOCALMFG&005D\7&7047859&0&383E516F7152_C00000000"))
    inc = ports.describe(_Port("COM17", "Standard Serial over Bluetooth link (COM17)",
                               r"BTHENUM\{00001101-0000-1000-8000-00805F9B34FB}_LOCALMFG&0000\7&7047859&0&000000000000_00000006"))
    assert (usb["kind"], usb["recommended"]) == ("usb", True)
    assert (out["kind"], out["board_name"], out["recommended"]) == ("bluetooth-outgoing", "SH-EXG-001", True)
    assert "SH-EXG-001" in out["label"]
    assert (inc["kind"], inc["recommended"]) == ("bluetooth-incoming", False)


def test_open_errors_explain_the_link(monkeypatch):
    from app.acquisition import ports

    timeout = OSError(22, "The semaphore timeout period has expired.", None, 121)
    listed = {"COM19": {"kind": "bluetooth-outgoing", "board_name": "SH-GSR-001"}, "COM18": {"kind": "bluetooth-incoming"},
              "COM3": {"kind": "usb"}}
    monkeypatch.setattr(ports, "lookup", lambda port: listed.get(port))
    bt = ports.open_error("COM19", timeout)
    assert "SH-GSR-001" in bt and "switched on" in bt and "EN/RESET" in bt
    assert "outgoing" in ports.open_error("COM18", timeout)
    assert "Serial Monitor" in ports.open_error("COM3", PermissionError("Access is denied"))
    assert "not present" in ports.open_error("COM42", FileNotFoundError("no such port"))
    assert "Wi-Fi" in ports.open_error("tcp://192.168.1.5:3333", OSError("timed out"))


def test_wifi_rejects_this_computer_and_app_ports(client, auth, monkeypatch):
    """Typing the PC's own address or the app's port (e.g. 192.168.1.16:5173) gets a clear message, not a timeout."""
    from app.acquisition import ports

    monkeypatch.setattr(ports, "own_addresses", lambda: {"192.168.1.16"})
    r = client.post(f"{API}/hardware/connect", headers=auth("admin"), json={"port": "tcp://192.168.1.16:5173", "baud": 115200})
    assert r.status_code == 400 and "web page" in r.json()["detail"] and "3333" in r.json()["detail"]
    r = client.post(f"{API}/hardware/connect", headers=auth("admin"), json={"port": "tcp://192.168.1.16:3333", "baud": 115200})
    assert r.status_code == 400 and "this computer's own address" in r.json()["detail"]


def test_bluetooth_open_is_retried_once(monkeypatch):
    """Windows often fails the first page of an idle Bluetooth board with a semaphore timeout."""
    import serial

    from app.acquisition import serial_service

    calls = []

    def fake_serial(port, baud, **kw):
        calls.append(port)
        if len(calls) == 1:
            raise serial.SerialException("could not open port 'COM19': OSError(22, 'The semaphore timeout period has expired.', None, 121)")
        return "link"

    monkeypatch.setattr(serial_service.serial, "Serial", fake_serial)
    monkeypatch.setattr(serial_service.time, "sleep", lambda s: None)
    assert serial_service._open_real("COM19", 115200) == "link" and calls == ["COM19", "COM19"]

    calls.clear()

    def busy(port, baud, **kw):
        calls.append(port)
        raise serial.SerialException("could not open port 'COM3': PermissionError(13, 'Access is denied.')")

    monkeypatch.setattr(serial_service.serial, "Serial", busy)
    with pytest.raises(serial.SerialException):
        serial_service._open_real("COM3", 115200)
    assert calls == ["COM3"]  # other errors are not retried


def test_wifi_board_over_tcp(client, monkeypatch):
    """A local TCP server stands in for a board running the Wi-Fi firmware."""
    import socket
    import threading

    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "wifi_token", "lab-secret")
    server = socket.socket()
    server.bind(("127.0.0.1", 0))
    server.listen(1)
    port = server.getsockname()[1]
    received: list[str] = []

    def board():
        conn, _ = server.accept()
        with conn:
            f = conn.makefile("rwb")
            received.append(f.readline().decode().strip())            # AUTH line
            f.write((exg_line("EOG", 250) + "\n").encode())
            f.flush()
            received.append(f.readline().decode().strip())            # a command
    threading.Thread(target=board, daemon=True).start()

    m = SerialManager()
    m.connect(f"tcp://127.0.0.1:{port}", 115200)
    try:
        assert m.link == "wifi" and m.device_uid.startswith("wifi-127-0-0-1")
        assert wait(lambda: m.stats["readings"] == 1)
        m.send_command("STATUS")
        assert wait(lambda: len(received) == 2)
        assert received == ["AUTH lab-secret", "STATUS"]
    finally:
        m.disconnect()
        server.close()


def test_link_is_not_closed_under_a_command(client):
    """A board that drops the link while a command is being written must not crash the write.

    pyserial's socket link raises TypeError if another thread closes it in the middle of write(); the reader thread
    closes the link when it sees the disconnect, so it has to wait for the write to finish.
    """
    import threading

    import serial

    class SlowWriteLink:
        def __init__(self):
            self.is_open = True
            self.writing = threading.Event()

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            self.close()

        def readline(self):
            if self.writing.is_set():
                raise serial.SerialException("socket disconnected")   # the board hung up after the command
            time.sleep(0.01)
            return b""

        def write(self, data):
            self.writing.set()
            time.sleep(0.3)                                             # the reader sees the hang-up meanwhile
            if not self.is_open:
                raise TypeError("argument must be an int, or have a fileno() method.")  # what pyserial does
            return len(data)

        def flush(self):
            pass

        def close(self):
            self.is_open = False

    opened = []

    def opener(port, baud):
        if opened:
            raise serial.SerialException("board gone")
        opened.append(SlowWriteLink())
        return opened[0]

    m = SerialManager(opener=opener, reconnect_delay=0.05)
    m.connect("COM42", 115200)
    try:
        assert wait(lambda: m._link is not None)
        m.send_command("STATUS")                                       # completes; no TypeError
        assert m.stats["commands_sent"] == 1
        assert wait(lambda: m.state == "reconnecting")
        assert not opened[0].is_open
    finally:
        m.disconnect()


def test_wifi_address_validation_and_unreachable(client, auth):
    bad = client.post(f"{API}/hardware/connect", headers=auth("student"), json={"port": "tcp://evil host:3333", "baud": 115200})
    assert bad.status_code == 422
    r = client.post(f"{API}/hardware/connect", headers=auth("student"), json={"port": "tcp://127.0.0.1:19", "baud": 115200})
    assert r.status_code == 400


def test_board_announces_its_wifi_address():
    m = manager()
    m.process_line('{"type":"wifi","device_id":"SH-ECG-001","ip":"192.168.1.57","port":3333,"hostname":"sh-ecg-001"}')
    assert m.status()["wifi_address"] == "tcp://192.168.1.57:3333"
    m.process_line('{"type":"wifi","device_id":"SH-ECG-001","ip":"not-an-ip; rm","port":3333}')
    assert m.status()["wifi_address"] == "tcp://192.168.1.57:3333"
