"""Shared path for validated adapter readings, whatever the transport (USB serial or MQTT)."""
import logging
import threading
import time
from datetime import timedelta

from pydantic import BaseModel
from sqlalchemy import delete, select

from ..core.config import get_settings
from ..core.db import SessionLocal
from ..models import Device, Sensor, SensorReading, utcnow
from .adapters import SensorAdapter
from .hub import hub

log = logging.getLogger("aiota.readings")


class HistoryWriter:
    """Buffers readings and writes them in small transactions; prunes old rows hourly."""

    def __init__(self, flush_every: float = 5.0, batch: int = 20):
        self.lock = threading.Lock()
        self.buffer: list[SensorReading] = []
        self.flush_every, self.batch = flush_every, batch
        self.last_flush = time.monotonic()
        self.last_prune = 0.0
        self.heartbeats: dict[str, tuple] = {}

    def add(self, row: SensorReading, device_uid: str, adapter: SensorAdapter) -> None:
        with self.lock:
            self.buffer.append(row)
            self.heartbeats[device_uid] = (row.received_at, adapter)
            due = len(self.buffer) >= self.batch or time.monotonic() - self.last_flush >= self.flush_every
        if due:
            self.flush()

    def flush_if_due(self) -> None:
        if self.buffer and time.monotonic() - self.last_flush >= self.flush_every:
            self.flush()

    def flush(self) -> None:
        with self.lock:
            rows, self.buffer = self.buffer, []
            beats, self.heartbeats = self.heartbeats, {}
            self.last_flush = time.monotonic()
        if not rows and not beats:
            return
        try:
            with SessionLocal() as db:
                db.add_all(rows)
                for uid, (at, adapter) in beats.items():
                    device = db.scalar(select(Device).where(Device.device_uid == uid))
                    if device is None:
                        continue
                    device.last_heartbeat = at
                    device.packets_received += sum(1 for r in rows if r.device_uid == uid)
                    if adapter.sensor_type not in (device.capabilities or []):
                        device.capabilities = [*(device.capabilities or []), adapter.sensor_type]
                    sensor = db.scalar(select(Sensor).where(Sensor.sensor_uid == adapter.sensor_uid))
                    if sensor is not None and sensor.device_id is None:
                        sensor.device_id = device.id
                if time.monotonic() - self.last_prune > 3600:
                    self.last_prune = time.monotonic()
                    cutoff = utcnow() - timedelta(days=get_settings().history_days)
                    db.execute(delete(SensorReading).where(SensorReading.received_at < cutoff))
                db.commit()
        except Exception:  # storage problems must never stop acquisition
            log.exception("Could not store sensor readings")


history = HistoryWriter()
_seq = {"n": 0}
_last_stored: dict[tuple[str, str], float] = {}


def accept(adapter: SensorAdapter, reading: BaseModel, *, device_id: str, mode: str) -> list[dict]:
    """Stamp with server time, broadcast to live clients and queue for history. Returns the messages."""
    received_at = utcnow()
    _seq["n"] += 1
    messages = adapter.messages(reading, device_id=device_id, mode=mode, received_at=received_at, seq=_seq["n"])
    for m in messages:
        hub.publish_threadsafe(m)
    key = (device_id, adapter.sensor)
    now = time.monotonic()
    if adapter.history_every_s and now - _last_stored.get(key, -1e9) < adapter.history_every_s:
        return messages  # live only; full-rate samples are kept by session recordings
    _last_stored[key] = now
    history.add(SensorReading(device_uid=device_id, sensor=adapter.sensor, mode=mode, received_at=received_at,
                              data=reading.model_dump()), device_id, adapter)
    return messages
