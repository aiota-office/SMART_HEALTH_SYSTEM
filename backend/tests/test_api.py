import json
import time

import pytest

from app.acquisition import protocol
from app.acquisition.ingest import ingestor
from app.acquisition.serial_service import serial_service
from app.api.lab import convert
from app.schemas import CalibrationIn

API = "/api/v1"


def record(client, headers, channels=("ECG",), seconds=1.5, experiment="ecg"):
    token = headers["Authorization"].split()[1]
    with client.websocket_connect(f"{API}/ws/live") as ws:
        ws.send_json({"action": "auth", "token": token})
        ready = ws.receive_json()
        assert ready["type"] == "ready"
        assert ready["mode"] == "hardware"  # sensors first; simulation only when asked for
        ws.send_json({"action": "mode", "mode": "simulation"})
        ws.send_json({"action": "subscribe", "channels": list(channels)})
        ws.send_json({"action": "record_start", "name": "test run", "experiment": experiment})
        seen, end = [], None
        deadline = None
        while True:
            m = ws.receive_json()
            seen.append(m)
            if m["type"] == "recording" and m["active"]:
                deadline = time.monotonic() + seconds
            if deadline and time.monotonic() > deadline and end is None:
                ws.send_json({"action": "record_stop"})
                end = True
            if m["type"] == "notice" and m.get("session_id"):
                return m["session_id"], seen


def test_authentication_required_and_bad_password(client):
    assert client.get(f"{API}/devices").status_code == 401
    assert client.post(f"{API}/auth/login", json={"username": "admin", "password": "wrong"}).status_code == 401


def test_setup_refused_once_users_exist(client, auth):
    r = client.post(f"{API}/auth/setup", json={"username": "intruder", "full_name": "x", "password": "longpassword1"})
    assert r.status_code == 409


@pytest.mark.parametrize("who,method,path,body", [
    ("student", "post", "/devices", {"device_uid": "x1", "name": "x", "controller": "ESP32"}),
    ("student", "get", "/users", None),
    ("student", "get", "/system/audit", None),
    ("demo", "post", "/quizzes/1/attempt", {"answers": [0]}),
    ("faculty", "post", "/users", {"username": "nobody", "full_name": "n", "password": "longpassword1"}),
])
def test_server_side_roles(client, auth, who, method, path, body):
    kwargs = {"headers": auth(who)}
    if body is not None:
        kwargs["json"] = body
    assert client.request(method, API + path, **kwargs).status_code == 403


def test_logout_revokes_token(client, auth):
    admin = auth("admin")
    client.post(f"{API}/users", headers=admin, json={"username": "temp1", "full_name": "T", "password": "longpassword1"})
    token = client.post(f"{API}/auth/login", json={"username": "temp1", "password": "longpassword1"}).json()["token"]
    h = {"Authorization": f"Bearer {token}"}
    assert client.post(f"{API}/auth/logout", headers=h).status_code == 204
    assert client.get(f"{API}/auth/me", headers=h).status_code == 401


def test_websocket_rejects_missing_token(client):
    from starlette.websockets import WebSocketDisconnect
    with client.websocket_connect(f"{API}/ws/live") as ws:
        ws.send_json({"action": "auth", "token": "nope"})
        with pytest.raises(WebSocketDisconnect):
            ws.receive_json()


def test_simulation_stream_record_replay_report(client, auth):
    h = auth("student")
    sid, seen = record(client, h)
    waves = [m for m in seen if m["type"] == "waveform"]
    assert waves and all(m["mode"] == "simulation" for m in waves)
    w = client.get(f"{API}/waveforms/{sid}/ECG", headers=h).json()
    assert w["sample_rate"] == 250 and len(w["samples"]) > 200
    for fmt, magic in [("pdf", b"%PDF"), ("xlsx", b"PK"), ("csv", b"# SIMULATED"), ("json", b'{"mode": "simulation"')]:
        r = client.get(f"{API}/reports/{sid}.{fmt}", headers=h)
        assert r.status_code == 200 and r.content.startswith(magic), fmt
    a = client.post(f"{API}/analytics/sessions/{sid}", headers=h,
                    json={"channel": "ECG", "steps": [{"type": "notch", "freq": 50}]})
    assert a.status_code == 200 and a.json()["spectrum"]["f"]
    bad = client.post(f"{API}/analytics/sessions/{sid}", headers=h,
                      json={"channel": "ECG", "steps": [{"type": "lowpass", "high": 900}]})
    assert bad.status_code == 422


def test_session_privacy_and_review(client, auth):
    h = auth("student")
    sid, _ = record(client, h, seconds=0.5)
    assert client.get(f"{API}/sessions/{sid}", headers=auth("demo")).status_code == 404
    r = client.post(f"{API}/sessions/{sid}/review", headers=auth("faculty"), json={"remarks": "Good", "grade": 80})
    assert r.status_code == 200 and r.json()["grade"] == 80
    assert client.delete(f"{API}/sessions/{sid}", headers=h).status_code == 204
    assert client.get(f"{API}/sessions/{sid}", headers=h).status_code == 404


def test_viewer_cannot_record(client, auth):
    token = auth("demo")["Authorization"].split()[1]
    with client.websocket_connect(f"{API}/ws/live") as ws:
        ws.send_json({"action": "auth", "token": token})
        ws.receive_json()
        ws.send_json({"action": "record_start", "name": "x"})
        for _ in range(50):
            m = ws.receive_json()
            if m["type"] == "error":
                return
    pytest.fail("expected an error")


def test_device_registration_and_mqtt_validation(client, auth):
    admin = auth("admin")
    body = {"device_uid": "node-t1", "name": "Test node", "controller": "ESP32"}
    assert client.post(f"{API}/devices", headers=admin, json=body).status_code == 201
    assert client.post(f"{API}/devices", headers=admin, json=body).status_code == 409
    msg = {"schema_version": 1, "device_id": "node-t1", "sensor_id": "ecg-001", "sensor_type": "ECG", "sequence": 1,
           "mode": "hardware", "measurements": {"heart_rate": {"value": 78, "unit": "bpm"}}}
    topic = f"{protocol.TOPIC_PREFIX}/node-t1/telemetry"
    assert ingestor.handle_raw(topic, json.dumps(msg).encode())
    assert ingestor.handle_raw(topic, json.dumps({**msg, "sequence": 4}).encode())
    for bad in [b"not json", json.dumps({**msg, "schema_version": 2}).encode(),
                json.dumps({**msg, "device_id": "other"}).encode(),
                json.dumps({**msg, "measurements": {}}).encode()]:
        assert not ingestor.handle_raw(topic, bad)
    assert not ingestor.handle_raw(f"{protocol.TOPIC_PREFIX}/ghost/telemetry",
                                   json.dumps({**msg, "device_id": "ghost"}).encode())
    d = next(d for d in client.get(f"{API}/devices", headers=admin).json() if d["device_uid"] == "node-t1")
    assert d["online"] and d["packets_lost"] == 2


def test_simulated_device_data_never_recorded_as_hardware(client, auth):
    from app.models import User
    from app.core.db import SessionLocal
    from app.services.recorder import Recorder
    with SessionLocal() as db:
        user = db.query(User).filter_by(username="student").one()
    rec = Recorder(user, "hw run", "ecg", "hardware")
    rec.add({"type": "waveform", "channel": "ECG", "fs": 250, "unit": "mV", "samples": [0.1] * 300,
             "mode": "simulation", "device_id": "node-sim"})
    sid = rec.stop()
    assert client.get(f"{API}/sessions/{sid}", headers=auth("student")).json()["mode"] == "simulation"


def test_serial_frames(client, auth):
    good = protocol.encode_frame("AS1,node-001,TEMP,1,1000,temperature,33.4,degC,valid")
    assert protocol.parse_frame(good)["message"].measurements["temperature"].value == 33.4
    wave = protocol.encode_frame("AW1,node-001,ECG,2,1000,250,adc,512;513;514")
    assert protocol.parse_frame(wave)["message"].samples == [512, 513, 514]
    for bad in [good[:-2] + "00", "garbage", protocol.encode_frame("AS1,a,b"),
                protocol.encode_frame("AW1,node-001,ECG,x,1,250,adc,1")]:
        with pytest.raises(protocol.FrameError):
            protocol.parse_frame(bad)
    assert serial_service.process_line(good) == "frame"
    assert serial_service.process_line("noise") == "text"  # banners and debug prints are logged, not errors


def test_binary_waveform_payload():
    import base64
    import numpy as np
    raw = base64.b64encode(np.array([1, -2, 300], dtype="<i2").tobytes()).decode()
    m = protocol.Waveform(schema_version=1, device_id="d", sensor_id="s", sensor_type="EMG", sequence=0,
                          mode="hardware", sample_rate=500, unit="mV", samples_b64=raw, scale=0.5)
    assert m.samples == [0.5, -1.0, 150.0]


def test_calibration_conversion_and_history(client, auth):
    unvalidated = CalibrationIn(sensor_uid="ecg-001", unit="mV", gain=2)
    assert convert(unvalidated, 1023) == {"raw": 1023, "volts": 5.0, "value": 5.0, "unit": "V"}
    valid = CalibrationIn(sensor_uid="ecg-001", offset=1, gain=2, unit="mV", validated=True, reference="ref")
    assert convert(valid, 1023)["value"] == pytest.approx(8.0)
    with pytest.raises(ValueError):
        convert(valid, 2000)
    admin = auth("admin")
    assert client.post(f"{API}/calibration", headers=admin,
                       json={"sensor_uid": "ecg-001", "validated": True}).status_code == 422
    first = client.post(f"{API}/calibration", headers=admin, json={"sensor_uid": "ecg-001"}).json()
    client.post(f"{API}/calibration", headers=admin, json={"sensor_uid": "ecg-001", "offset": 0.1})
    assert client.post(f"{API}/calibration/{first['id']}/activate", headers=admin).json()["active"]
    active = [c for c in client.get(f"{API}/calibration?sensor_uid=ecg-001", headers=admin).json() if c["active"]]
    assert [c["id"] for c in active] == [first["id"]]


def test_quiz_scoring_hides_answers_and_awards_once(client, auth):
    h = auth("student")
    quiz = client.get(f"{API}/quizzes", headers=h).json()[0]
    detail = client.get(f"{API}/quizzes/{quiz['id']}", headers=h).json()
    assert "correct_index" not in json.dumps(detail)
    n = len(detail["questions"])
    first = client.post(f"{API}/quizzes/{quiz['id']}/attempt", headers=h, json={"answers": [0] * n}).json()
    right = [r["correct_index"] for r in first["results"]]
    a = client.post(f"{API}/quizzes/{quiz['id']}/attempt", headers=h, json={"answers": right}).json()
    b = client.post(f"{API}/quizzes/{quiz['id']}/attempt", headers=h, json={"answers": right}).json()
    assert a["score"] == n and b["xp_gained"] == 0
    assert first["xp_gained"] + a["xp_gained"] == 30


def test_fault_challenge(client, auth):
    h = auth("student")
    cid = client.post(f"{API}/faults/challenge", headers=h).json()["id"]
    assert client.post(f"{API}/faults/challenge/{cid}/hint", headers=h).json()["hints_used"] == 1
    r = client.post(f"{API}/faults/challenge/{cid}/answer", headers=h, json={"fault_code": "packet_loss"}).json()
    assert r["correct"] == (r["actual"] == "packet_loss")
    assert client.post(f"{API}/faults/challenge/{cid}/answer", headers=h,
                       json={"fault_code": "packet_loss"}).status_code == 409


def test_assignment_and_observation_progress(client, auth):
    student, faculty = auth("student"), auth("faculty")
    batch = client.get(f"{API}/learning/structure", headers=faculty).json()["batches"][0]["id"]
    assert client.post(f"{API}/learning/assignments", headers=faculty,
                       json={"experiment_code": "emg", "batch_id": batch}).status_code == 201
    assert any(a["experiment_code"] == "emg" for a in client.get(f"{API}/learning/assignments", headers=student).json())
    sid, _ = record(client, student, channels=("EMG",), seconds=5.6, experiment="emg")
    r = client.patch(f"{API}/sessions/{sid}", headers=student,
                     json={"observations": "Envelope rose clearly during each contraction."})
    assert r.json()["xp_gained"] == 50


def test_assistant_is_grounded_and_refuses_diagnosis(client, auth):
    h = auth("student")
    r = client.post(f"{API}/assistant/ask", headers=h, json={"question": "How does the GSR sensor work?"}).json()
    assert r["provider"] == "local" and r["sources"] and "[1]" in r["answer"]
    r = client.post(f"{API}/assistant/ask", headers=h, json={"question": "Can you diagnose my heart?"}).json()
    assert r["provider"] == "safety"


def test_live_stream_sends_no_simulated_data_by_default(client, auth):
    """Sensors first: until a page asks for simulation, nothing generated is streamed."""
    token = auth("student")["Authorization"].split()[1]
    with client.websocket_connect(f"{API}/ws/live") as ws:
        ws.send_json({"action": "auth", "token": token})
        assert ws.receive_json()["mode"] == "hardware"
        ws.send_json({"action": "subscribe", "channels": ["ECG", "PPG"]})
        time.sleep(0.6)  # several simulator ticks would have passed
        ws.send_json({"action": "ping", "t": 1})
        while (m := ws.receive_json())["type"] != "pong":
            assert m["type"] not in ("waveform", "scalars", "sensor_reading") or m.get("mode") == "hardware", m
