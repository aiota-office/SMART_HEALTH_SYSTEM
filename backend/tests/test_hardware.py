"""MLX90614 USB integration, tested with mock serial sources (no physical hardware involved)."""
import json
import time

import pytest
import serial

from app.acquisition import adapters, protocol
from app.acquisition.ingest import ingestor
from app.acquisition.readings import history
from app.acquisition.serial_service import SerialManager, serial_service

API = "/api/v1"
EXAMPLE = {"sensor": "MLX90614", "ambient_c": 30.81, "surface_c": 34.52, "surface_f": 94.14, "minimum_c": 34.46,
           "maximum_c": 34.58, "variation_c": 0.12, "stable": True, "warmed_up": True, "samples": 20}


def line(**changes) -> str:
    return json.dumps({**EXAMPLE, **changes})


class FakeSerial:
    """A scripted serial port. After its lines run out it either idles or fails like an unplugged cable."""

    def __init__(self, lines, fail_after=False):
        self.lines = [l.encode() + b"\n" for l in lines]
        self.fail_after = fail_after
        self.closed = False

    def readline(self):
        if self.lines:
            return self.lines.pop(0)
        if self.fail_after:
            raise serial.SerialException("device disconnected")
        time.sleep(0.02)
        return b""

    def close(self):
        self.closed = True

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


def wait_for(cond, timeout=3.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return True
        time.sleep(0.02)
    return False


# ------------------------------------------------------------------ parsing and validation
def test_example_reading_is_valid():
    r = adapters.find("MLX90614").parse(EXAMPLE)
    assert r.surface_c == 34.52 and r.stable is True and r.samples == 20


@pytest.mark.parametrize("bad", [
    {"surface_c": None},
    {"stable": "yes"},
    {"samples": 0},
    {"samples": 20.5},
    {"surface_f": 120.0},                          # does not match surface_c
    {"minimum_c": 35.0},                           # minimum above maximum
    {"variation_c": 2.0},                          # does not equal max - min
    {"ambient_c": 400.0},                          # outside the sensor's ambient range
    {"surface_c": float("nan")},
])
def test_invalid_readings_are_rejected(bad):
    obj = {**EXAMPLE, **bad}
    with pytest.raises(Exception):
        adapters.find("MLX90614").parse(json.loads(json.dumps(obj, allow_nan=True)) if bad != {"surface_c": float("nan")} else obj)


def test_registry_lists_planned_adapters_without_accepting_them():
    names = {a.sensor: a.status for a in adapters.ADAPTERS.values()}
    assert {k for k, v in names.items() if v == "available"} == {"MLX90614", "DFROBOT_ECG", "GROVE_EMG", "GROVE_GSR", "BIOAMP_EXG",
                                                                    "SEN0518", "MR60BHA2"}
    assert {k for k, v in names.items() if v == "planned"} == {"MAX30102"}
    with pytest.raises(ValueError):
        adapters.find("MAX30102").parse({"sensor": "MAX30102"})


def test_process_line_classifies_and_counts(client):
    m = SerialManager(opener=lambda *a: FakeSerial([]))
    m.port, m.device_uid = "COM98", "usb-com98"
    assert m.process_line("MLX90614 thermometer starting...") == "text"
    assert m.process_line("") == "empty"
    assert m.process_line('{"sensor": "MLX90614", "ambient') == "invalid"        # incomplete JSON
    assert m.process_line("[1, 2]") == "text"                                    # not a reading
    assert m.process_line('{"sensor": "UNKNOWN"}') == "invalid"
    assert m.process_line('{"sensor": "MAX30102", "spo2": 98}') == "invalid"     # planned, not implemented
    assert m.process_line(line(stable="yes")) == "invalid"
    assert m.process_line(line()) == "reading"
    s = m.status()
    assert (s["readings"], s["errors"], s["text_lines"], s["lines"]) == (1, 4, 2, 7)
    assert s["sensor"] == "MLX90614" and s["last_reading_at"]
    kinds = [r["kind"] for r in m.raw]
    assert kinds.count("invalid") == 4 and "reading" in kinds


def test_stale_detection_with_fake_clock(client, monkeypatch):
    now = {"t": 100.0}
    m = SerialManager(opener=lambda *a: FakeSerial([]), clock=lambda: now["t"])
    m.port, m.device_uid, m.state = "COM97", "usb-com97", "connected"
    m._connected_mono = 100.0
    assert not m.is_stale()
    now["t"] = 106.0
    assert m.is_stale()                      # connected but nothing valid has arrived
    assert m.process_line(line()) == "reading"
    assert not m.is_stale()
    now["t"] = 112.0
    assert m.status()["stale"] is True and m.status()["seconds_since_reading"] == 6.0


# ------------------------------------------------------------------ connection management
def test_connect_reads_lines_and_disconnects(client):
    m = SerialManager(opener=lambda port, baud: FakeSerial(["booting", line(), line(surface_c=34.5, minimum_c=34.4, maximum_c=34.6, variation_c=0.2, surface_f=94.1)]))
    status = m.connect("COM96", 115200)
    assert status["state"] == "connected" and status["device_uid"] == "usb-com96"
    assert wait_for(lambda: m.stats["readings"] == 2)
    assert m.status()["sensor"] == "MLX90614"
    assert m.disconnect()["state"] == "disconnected"
    assert m.thread is None


def test_reconnects_after_cable_is_pulled(client):
    opened = []

    def opener(port, baud):
        opened.append(port)
        if len(opened) == 2:
            raise serial.SerialException("port not found")      # first retry fails
        return FakeSerial([line()], fail_after=len(opened) == 1)

    m = SerialManager(opener=opener, reconnect_delay=0.05)
    m.connect("COM95", 115200)
    assert wait_for(lambda: len(opened) >= 3 and m.state == "connected" and m.stats["readings"] >= 2, timeout=10)
    assert m.stats["reconnects"] >= 1
    m.disconnect()


def test_open_failure_is_reported(client, auth):
    r = client.post(f"{API}/hardware/connect", headers=auth("admin"), json={"port": "COM199", "baud": 115200})
    assert r.status_code == 400 and "COM199" in r.json()["detail"]


def test_hardware_permissions(client, auth):
    assert client.get(f"{API}/hardware/ports", headers=auth("student")).status_code == 200
    assert client.post(f"{API}/hardware/connect", headers=auth("demo"), json={"port": "COM3", "baud": 115200}).status_code == 403
    assert client.get(f"{API}/hardware/status", headers=auth("demo")).status_code == 200
    assert client.post(f"{API}/hardware/connect", headers=auth("student"), json={"port": "rm -rf", "baud": 115200}).status_code == 422
    assert client.post(f"{API}/hardware/connect", headers=auth("student"), json={"port": "COM3", "baud": 1234}).status_code == 422


# ------------------------------------------------------------------ live delivery and history
def test_websocket_delivers_hardware_readings(client, auth):
    token = auth("student")["Authorization"].split()[1]
    serial_service.port, serial_service.device_uid = "COM94", "usb-com94"
    try:
        with client.websocket_connect(f"{API}/ws/live") as ws:
            ws.send_json({"action": "auth", "token": token})
            seen = {ws.receive_json()["type"], ws.receive_json()["type"]}
            assert seen == {"ready", "hardware_status"}
            ws.send_json({"action": "subscribe", "channels": ["TEMP"]})
            ws.send_json({"action": "mode", "mode": "hardware"})
            while ws.receive_json()["type"] != "mode":
                pass
            assert serial_service.process_line(line()) == "reading"
            got = {}
            for _ in range(40):
                m = ws.receive_json()
                got.setdefault(m["type"], m)
                if {"sensor_reading", "scalars", "waveform"} <= got.keys():
                    break
            assert got["sensor_reading"]["mode"] == "hardware" and got["sensor_reading"]["data"]["surface_c"] == 34.52
            assert got["sensor_reading"]["received_at"].endswith("Z")
            assert got["scalars"]["values"]["temperature"]["value"] == 34.52
            assert got["waveform"]["channel"] == "TEMP" and got["waveform"]["mode"] == "hardware"
    finally:
        serial_service.port = serial_service.device_uid = None


def test_simulation_mode_never_shows_hardware_readings(client, auth):
    token = auth("student")["Authorization"].split()[1]
    serial_service.port, serial_service.device_uid = "COM93", "usb-com93"
    try:
        with client.websocket_connect(f"{API}/ws/live") as ws:
            ws.send_json({"action": "auth", "token": token})
            ws.receive_json(), ws.receive_json()
            ws.send_json({"action": "mode", "mode": "simulation"})
            while ws.receive_json()["type"] != "mode":
                pass
            serial_service.process_line(line(surface_c=36.0, minimum_c=35.9, maximum_c=36.1, variation_c=0.2, surface_f=96.8))
            readings = []
            for _ in range(60):
                m = ws.receive_json()
                if m["type"] == "sensor_reading":
                    readings.append(m)
                if len(readings) >= 1:
                    break
            assert readings and all(r["mode"] == "simulation" for r in readings)
            assert all(r["data"]["surface_c"] != 36.0 for r in readings)
    finally:
        serial_service.port = serial_service.device_uid = None


def test_history_and_csv(client, auth):
    m = SerialManager(opener=lambda *a: FakeSerial([]))
    m.port, m.device_uid = "COM92", "usb-com92"
    for _ in range(3):
        assert m.process_line(line()) == "reading"
    history.flush()
    h = client.get(f"{API}/hardware/history?minutes=5", headers=auth("student")).json()
    mine = [p for p in h["points"] if p["device_uid"] == "usb-com92"]
    assert len(mine) == 3 and mine[0]["mode"] == "hardware" and mine[0]["t"].endswith("Z")
    csv = client.get(f"{API}/hardware/history.csv?minutes=5", headers=auth("student")).text
    assert "not core body temperature" in csv and "usb-com92" in csv and "surface_c" in csv.splitlines()[1]


def test_mqtt_reading_topic_uses_same_adapters(client, auth):
    client.post(f"{API}/devices", headers=auth("admin"), json={"device_uid": "esp-t1", "name": "ESP gateway", "controller": "ESP32"})
    topic = f"{protocol.TOPIC_PREFIX}/esp-t1/reading"
    assert ingestor.handle_raw(topic, line().encode())
    assert not ingestor.handle_raw(topic, line(stable="no").encode())
    assert not ingestor.handle_raw(f"{protocol.TOPIC_PREFIX}/ghost/reading", line().encode())


def test_mock_port_is_labelled_simulation(client):
    from app.acquisition.serial_service import MOCK_PORT, MockSerial

    m = SerialManager(opener=lambda *a: MockSerial(period=0.01))
    m.connect(MOCK_PORT, 115200)
    assert wait_for(lambda: m.stats["readings"] >= 2 and m.stats["text_lines"] == 2)
    assert m.mode == "simulation" and m.status()["mode"] == "simulation"
    m.disconnect()


# Exactly as printed by the status-block firmware on the delivered board (2026-12-15).
STATUS_BLOCK = """------------------------------------
Ambient Temperature : 25.70 C
Surface Temperature : 25.55 C
Surface Temperature : 77.98 F
Minimum Temperature : 25.31 C
Maximum Temperature : 25.67 C
Reading Variation   : 0.36 C
Reading Stability   : UNSTABLE
Thermal Status      : WARMING UP
Samples Collected   : 20
Sensor Status       : ONLINE
------------------------------------"""


def test_status_text_block_becomes_a_reading(client):
    m = SerialManager(opener=lambda *a: FakeSerial([]))
    m.port, m.device_uid = "COM91", "usb-com91"
    results = [m.process_line(l) for l in STATUS_BLOCK.splitlines()]
    assert results[-1] == "reading" and results.count("reading") == 1
    entry = [r for r in m.raw if r["kind"] == "reading"][-1]
    data = json.loads(entry["text"].split("-> ", 1)[1])
    assert data == {"sensor": "MLX90614", "ambient_c": 25.7, "surface_c": 25.55, "surface_f": 77.98, "minimum_c": 25.31,
                    "maximum_c": 25.67, "variation_c": 0.36, "stable": False, "warmed_up": False, "samples": 20}


def test_status_block_offline_or_partial_is_not_a_reading(client):
    m = SerialManager(opener=lambda *a: FakeSerial([]))
    m.port, m.device_uid = "COM90", "usb-com90"
    offline = STATUS_BLOCK.replace("ONLINE", "OFFLINE")
    assert "reading" not in [m.process_line(l) for l in offline.splitlines()]
    partial = "\n".join(STATUS_BLOCK.splitlines()[3:])        # connected mid-block
    assert "reading" not in [m.process_line(l) for l in partial.splitlines()]
    assert m.stats["readings"] == 0
