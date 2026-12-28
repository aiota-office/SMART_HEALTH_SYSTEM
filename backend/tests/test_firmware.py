"""Firmware upload from the website and Wi-Fi setup over USB (no board needed: esptool is replaced by a stand-in)."""
import hashlib
import json
import sys
import time

import pytest

from app.acquisition import flasher as flasher_mod
from app.acquisition.flasher import Flasher, FlashError
from app.acquisition.serial_service import SerialManager

API = "/api/v1"
USB = {"kind": "usb"}


def make_images(tmp_path, content=b"\xe9" + b"\x00" * 4095, tamper=False):
    (tmp_path / "SH-GSR-001.bin").write_bytes(content)
    sha = hashlib.sha256(content).hexdigest()
    manifest = {"schema_version": 1, "images": [
        {"id": "SH-GSR-001", "device_id": "SH-GSR-001", "chip": "esp32", "file": "SH-GSR-001.bin", "size": len(content),
         "sha256": "0" * 64 if tamper else sha, "description": "Grove GSR"}]}
    (tmp_path / "manifest.json").write_text(json.dumps(manifest))
    return tmp_path


def fake_esptool(script: str):
    """A command builder that runs a tiny Python script instead of esptool."""
    return lambda chip, port, image: [sys.executable, "-c", script]


PROGRESS = (
    "import sys,time\n"
    "print('esptool v5.6.0'); print('Connected to ESP32 on COM3:')\n"
    "for p in (10.0, 55.5, 100.0):\n"
    "    sys.stdout.write(f'\\rWriting at 0x00010000 [====] {p:5.1f}% 1000/2000 bytes...'); sys.stdout.flush(); time.sleep(0.02)\n"
    "print(); print('Hash of data verified.'); print('Hard resetting via RTS pin...')\n"
)


def wait_done(f: Flasher, timeout=10.0):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if f.job and f.job.state in ("done", "failed"):
            return f.job
        time.sleep(0.02)
    raise AssertionError("upload did not finish")


def test_bundled_images_match_their_manifest():
    """The committed firmware/images: one per board type, each file present with the SHA-256 the manifest lists."""
    images = {i["id"]: i for i in Flasher().images()}
    assert set(images) == {"SH-TEMP-001", "SH-OXI-001", "SH-GSR-001", "SH-EMG-001", "SH-ECG-001", "SH-EXG-001",
                           "SH-EXG-002", "SH-RESP-001"}
    assert all(i["available"] for i in images.values()), [k for k, i in images.items() if not i["available"]]
    assert images["SH-RESP-001"]["chip"] == "esp32c6" and images["SH-GSR-001"]["chip"] == "esp32"


def test_images_are_listed_only_when_their_checksum_matches(tmp_path):
    good = Flasher(images_dir=make_images(tmp_path))
    assert good.images()[0]["available"] is True
    bad_dir = tmp_path / "bad"
    bad_dir.mkdir()
    bad = Flasher(images_dir=make_images(bad_dir, tamper=True), describe_port=lambda p: USB)
    assert bad.images()[0]["available"] is False
    with pytest.raises(FlashError, match="checksum"):
        bad.start("SH-GSR-001", "COM3")


@pytest.mark.parametrize("port_info,message", [
    (None, "not present"),
    ({"kind": "bluetooth-outgoing"}, "only be uploaded over a USB cable"),
    ({"kind": "bluetooth-incoming"}, "only be uploaded over a USB cable"),
])
def test_upload_needs_a_usb_port(tmp_path, port_info, message):
    f = Flasher(images_dir=make_images(tmp_path), describe_port=lambda p: port_info, command=fake_esptool(PROGRESS))
    with pytest.raises(FlashError, match=message):
        f.start("SH-GSR-001", "COM16")


def test_unknown_image_is_refused(tmp_path):
    f = Flasher(images_dir=make_images(tmp_path), describe_port=lambda p: USB)
    with pytest.raises(FlashError, match="Unknown"):
        f.start("SH-HACK-001", "COM3")


def test_upload_reports_progress_releases_the_port_and_finishes(tmp_path):
    released = []
    f = Flasher(images_dir=make_images(tmp_path), describe_port=lambda p: USB, command=fake_esptool(PROGRESS),
                release_port=released.append)
    job = f.start("SH-GSR-001", "COM3")
    assert f.busy_port == "COM3"
    with pytest.raises(FlashError, match="already running"):
        f.start("SH-GSR-001", "COM4")
    job = wait_done(f)
    assert (job.state, job.progress, job.error) == ("done", 100.0, None)
    assert released == ["COM3"]
    assert any("Hash of data verified" in l for l in job.log)
    assert sum(l.startswith("Writing at") for l in job.log) == 1  # progress lines replace each other
    assert f.busy_port is None


def test_failed_upload_keeps_esptool_error(tmp_path):
    script = "print('A fatal error occurred: Failed to connect to ESP32: No serial data received.'); raise SystemExit(2)"
    f = Flasher(images_dir=make_images(tmp_path), describe_port=lambda p: USB, command=fake_esptool(script))
    f.start("SH-GSR-001", "COM3")
    job = wait_done(f)
    assert job.state == "failed" and "Failed to connect" in job.error


def test_firmware_api_is_for_admin_and_faculty(client, auth, tmp_path, monkeypatch):
    test_flasher = Flasher(images_dir=make_images(tmp_path), describe_port=lambda p: USB, command=fake_esptool(PROGRESS))
    monkeypatch.setattr(flasher_mod, "flasher", test_flasher)
    monkeypatch.setattr("app.api.firmware.flasher", test_flasher)
    assert client.get(f"{API}/firmware/images", headers=auth("student")).status_code == 403
    listing = client.get(f"{API}/firmware/images", headers=auth("faculty")).json()
    assert listing["images"][0]["id"] == "SH-GSR-001"
    assert client.post(f"{API}/firmware/flash", headers=auth("student"), json={"image": "SH-GSR-001", "port": "COM3"}).status_code == 403
    assert client.post(f"{API}/firmware/flash", headers=auth("faculty"), json={"image": "../../etc", "port": "COM3"}).status_code == 422
    assert client.post(f"{API}/firmware/flash", headers=auth("faculty"), json={"image": "SH-GSR-001", "port": "tcp://1.2.3.4:3333"}).status_code == 422
    r = client.post(f"{API}/firmware/flash", headers=auth("faculty"), json={"image": "SH-GSR-001", "port": "COM3"})
    assert r.status_code == 202 and r.json()["port"] == "COM3"
    wait_done(test_flasher)
    assert client.get(f"{API}/firmware/job", headers=auth("faculty")).json()["state"] == "done"


class Recorder:
    def __init__(self):
        self.written: list[bytes] = []

    def readline(self):
        time.sleep(0.02)
        return b""

    def write(self, data):
        self.written.append(data)
        return len(data)

    def flush(self):
        pass

    def close(self):
        pass


def connected_manager(link_kind="usb"):
    rec = Recorder()
    m = SerialManager(opener=lambda *a: rec)
    m.state, m.link, m._link, m.port = "connected", link_kind, rec, "COM3"
    return m, rec


def test_wifi_setup_sends_short_hex_chunks_and_never_logs_the_password():
    m, rec = connected_manager()
    m.wifi_setup("set", "Lab Net 5G", "correct horse battery", "")
    lines = [w.decode().strip() for w in rec.written]
    assert lines[0] == "WIFI:BEGIN" and lines[-1] == "WIFI:SAVE"
    assert all(len(l) <= 29 and " " not in l and l == l.upper() for l in lines)  # fits every sketch's parser
    ssid = bytes.fromhex("".join(l[7:] for l in lines if l.startswith("WIFI:S:"))).decode()
    pw = bytes.fromhex("".join(l[7:] for l in lines if l.startswith("WIFI:P:"))).decode()
    assert (ssid, pw) == ("Lab Net 5G", "correct horse battery")
    logged = " ".join(e["text"] for e in m.raw)
    assert "correct" not in logged and "P:" in logged and pw.encode().hex().upper()[:10] not in logged


def test_wifi_setup_is_usb_only():
    m, _ = connected_manager("bluetooth")
    with pytest.raises(RuntimeError, match="USB"):
        m.wifi_setup("status")


def test_board_wifi_status_is_reported():
    m, _ = connected_manager()
    m.process_line('{"type":"wifi_status","device_id":"SH-GSR-001","configured":true,"ssid":"Lab Net","connected":true,'
                   '"ip":"192.168.1.57","port":3333,"token_required":false}')
    s = m.status()
    assert s["wifi_status"]["connected"] is True and s["wifi_address"] == "tcp://192.168.1.57:3333"


@pytest.mark.parametrize("body", [
    {"action": "set", "ssid": "", "password": "longenough"},
    {"action": "set", "ssid": "Lab", "password": "short"},
    {"action": "set", "ssid": "x" * 33, "password": ""},
    {"action": "set", "ssid": "Lab", "password": "longenough", "token": "has space"},
])
def test_wifi_setup_input_is_checked(client, auth, body):
    assert client.post(f"{API}/hardware/wifi", headers=auth("faculty"), json=body).status_code == 422


def test_wifi_setup_needs_permission_and_a_connected_board(client, auth):
    assert client.post(f"{API}/hardware/wifi", headers=auth("student"), json={"action": "status"}).status_code == 403
    assert client.post(f"{API}/hardware/wifi", headers=auth("faculty"), json={"action": "status"}).status_code == 409
