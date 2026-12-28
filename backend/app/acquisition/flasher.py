"""Upload a bundled firmware image to an ESP32 board on a USB port (website → Firmware page).

Only images listed in firmware/images/manifest.json can be written, and only after their SHA-256 matches, so the
website can never flash arbitrary code. Uploads go over USB only: Bluetooth and Wi-Fi links cannot reprogram a
board. One upload runs at a time; the serial link on that port is closed first. esptool (pinned in
requirements.txt) runs as a child process so a stuck upload can be stopped without affecting the server.
"""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import subprocess
import sys
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

from ..core.config import ROOT
from . import ports as port_info

log = logging.getLogger("aiota.flasher")
IMAGES_DIR = ROOT / "firmware" / "images"
UPLOAD_BAUD = 460800
TIMEOUT_S = 240
_PERCENT = re.compile(r"(\d{1,3}(?:\.\d+)?)\s?%")
_CHIPS = {"esp32", "esp32c6", "esp32s3", "esp32c3"}


class FlashError(Exception):
    """A request that cannot start (unknown image, wrong port, busy)."""


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


@dataclass
class Job:
    id: str
    image: str
    device_id: str
    port: str
    chip: str
    state: str = "starting"  # starting → writing → done | failed
    progress: float = 0.0
    started_at: str = field(default_factory=_now)
    finished_at: str | None = None
    error: str | None = None
    log: deque = field(default_factory=lambda: deque(maxlen=200))

    def public(self) -> dict:
        return {"id": self.id, "image": self.image, "device_id": self.device_id, "port": self.port, "chip": self.chip,
                "state": self.state, "progress": round(self.progress, 1), "started_at": self.started_at,
                "finished_at": self.finished_at, "error": self.error, "log": list(self.log)}


def esptool_command(chip: str, port: str, image: Path) -> list[str]:
    return [sys.executable, "-m", "esptool", "--chip", chip, "--port", port, "--baud", str(UPLOAD_BAUD),
            "--before", "default-reset", "--after", "hard-reset", "write-flash", "-z", "0x0", str(image)]


class Flasher:
    def __init__(self, images_dir: Path = IMAGES_DIR, describe_port: Callable[[str], dict | None] = port_info.lookup,
                 command: Callable[[str, str, Path], list[str]] = esptool_command, release_port: Callable[[str], None] | None = None):
        self.images_dir = images_dir
        self._describe_port = describe_port
        self._command = command
        self._release_port = release_port or (lambda port: None)
        self._lock = threading.Lock()
        self.job: Job | None = None
        self._checked: dict[str, tuple[float, bool]] = {}

    # ------------------------------------------------------------------ images
    def manifest(self) -> dict:
        try:
            return json.loads((self.images_dir / "manifest.json").read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"images": []}

    def _verified(self, entry: dict) -> bool:
        path = self.images_dir / entry.get("file", "")
        try:
            mtime = path.stat().st_mtime
        except OSError:
            return False
        cached = self._checked.get(entry["id"])
        if cached and cached[0] == mtime:
            return cached[1]
        ok = hashlib.sha256(path.read_bytes()).hexdigest() == entry.get("sha256")
        self._checked[entry["id"]] = (mtime, ok)
        return ok

    def images(self) -> list[dict]:
        out = []
        for e in self.manifest().get("images", []):
            if not isinstance(e, dict) or "id" not in e:
                continue
            out.append({k: e.get(k) for k in ("id", "device_id", "sketch", "chip", "board", "description", "size", "sha256")}
                       | {"available": self._verified(e)})
        return out

    # ------------------------------------------------------------------ jobs
    @property
    def busy_port(self) -> str | None:
        j = self.job
        return j.port if j and j.state in ("starting", "writing") else None

    def start(self, image_id: str, port: str) -> Job:
        entry = next((e for e in self.manifest().get("images", []) if isinstance(e, dict) and e.get("id") == image_id), None)
        if entry is None:
            raise FlashError(f"Unknown firmware image {image_id!r}")
        if entry.get("chip") not in _CHIPS:
            raise FlashError(f"Unsupported chip {entry.get('chip')!r}")
        if not self._verified(entry):
            raise FlashError(f"Firmware image {image_id} is missing or its checksum does not match; rebuild the images")
        info = self._describe_port(port)
        if info is None:
            raise FlashError(f"{port} is not present. Plug the board in by USB, then refresh.")
        if info.get("kind") != "usb":
            raise FlashError(f"{port} is a {info.get('kind', 'non-USB')} port. Firmware can only be uploaded over a USB cable.")
        with self._lock:
            if self.busy_port:
                raise FlashError(f"An upload to {self.busy_port} is already running")
            self.job = Job(id=uuid.uuid4().hex[:12], image=image_id, device_id=entry.get("device_id", image_id), port=port,
                           chip=entry["chip"])
            job = self.job
        threading.Thread(target=self._run, args=(job, self.images_dir / entry["file"]), daemon=True, name="aiota-flash").start()
        return job

    def _run(self, job: Job, image: Path) -> None:
        try:
            self._release_port(job.port)  # the serial link must let go of the port first
            job.log.append(f"Uploading {job.image} to {job.port} ({job.chip}) at {UPLOAD_BAUD} baud")
            proc = subprocess.Popen(self._command(job.chip, job.port, image), stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                    env={**os.environ, "NO_COLOR": "1", "PYTHONUNBUFFERED": "1"})
        except OSError as exc:
            return self._finish(job, f"Could not start esptool: {exc}")
        job.state = "writing"
        deadline = time.monotonic() + TIMEOUT_S
        buf = b""
        assert proc.stdout is not None
        while True:
            chunk = proc.stdout.read1(512) if hasattr(proc.stdout, "read1") else proc.stdout.read(512)
            if not chunk:
                break
            buf += chunk
            parts = re.split(rb"[\r\n]", buf)
            buf = parts.pop()
            for raw in parts:
                self._line(job, raw.decode("utf-8", "replace").strip())
            if time.monotonic() > deadline:
                proc.kill()
                return self._finish(job, f"Upload took longer than {TIMEOUT_S} s and was stopped")
        if buf:
            self._line(job, buf.decode("utf-8", "replace").strip())
        code = proc.wait()
        if code != 0:
            hint = next((l for l in reversed(job.log) if "error" in l.lower() or "failed" in l.lower()), f"esptool exit code {code}")
            return self._finish(job, hint)
        job.progress = 100.0
        self._finish(job, None)

    def _line(self, job: Job, line: str) -> None:
        if not line:
            return
        m = _PERCENT.search(line)
        if m and ("writing" in line.lower() or line.startswith("[")):
            job.progress = min(99.0, float(m.group(1)))
            if job.log and job.log[-1].startswith("Writing at"):
                job.log[-1] = line  # progress lines replace each other
                return
        job.log.append(line[:300])

    def _finish(self, job: Job, error: str | None) -> None:
        job.state = "failed" if error else "done"
        job.error = error
        job.finished_at = _now()
        job.log.append(error or "Upload complete. The board restarts with the new firmware.")
        log.info("Firmware upload %s to %s: %s", job.image, job.port, error or "ok")


def _release(port: str) -> None:
    from .serial_service import serial_service

    if serial_service.state != "disconnected" and (serial_service.port or "").upper() == port.upper():
        serial_service.disconnect()


flasher = Flasher(release_port=_release)
