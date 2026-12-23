"""Chunked, compressed waveform recording."""
import time
import zlib

import numpy as np
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core.config import get_settings
from ..core.db import SessionLocal
from ..models import ExperimentSession, ScalarMeasurement, User, WaveformChunk, utcnow

CHUNK_SECONDS = 5.0


def storage_bytes(db: Session) -> int:
    return int(db.scalar(select(func.coalesce(func.sum(func.length(WaveformChunk.data)), 0))) or 0)


def pack(samples: np.ndarray) -> bytes:
    return zlib.compress(samples.astype("<f4").tobytes(), 3)


def unpack(data: bytes) -> np.ndarray:
    return np.frombuffer(zlib.decompress(data), dtype="<f4").astype(float)


def load_channel(db: Session, session_id: int, channel: str) -> tuple[np.ndarray, float, str]:
    chunks = db.scalars(select(WaveformChunk).where(
        WaveformChunk.session_id == session_id, WaveformChunk.channel == channel).order_by(WaveformChunk.seq)).all()
    if not chunks:
        return np.array([]), 0.0, ""
    return np.concatenate([unpack(c.data) for c in chunks]), chunks[0].sample_rate, chunks[0].unit


class Recorder:
    def __init__(self, user: User, name: str, experiment_code: str, mode: str, meta: dict | None = None):
        with SessionLocal() as db:
            if storage_bytes(db) > get_settings().max_storage_mb * 1024 * 1024:
                raise RuntimeError("Recording storage limit reached; delete old sessions first")
            row = ExperimentSession(user_id=user.id, name=name[:160] or "Untitled session",
                                    experiment_code=experiment_code[:20], mode=mode, summary={"parameters": meta or {}})
            db.add(row)
            db.commit()
            self.session_id = row.id
        self.paused = False
        self.started = time.monotonic()
        self.buffers: dict[str, list] = {}
        self.info: dict[str, dict] = {}
        self.counts: dict[str, int] = {}
        self.seq: dict[str, int] = {}
        self.scalars: list[tuple[float, str, float, str]] = []
        self.last_scalar = 0.0
        self.devices: set[str] = set()
        self.simulated = mode == "simulation"

    def elapsed(self) -> float:
        return max((self.counts[c] / self.info[c]["fs"] for c in self.counts), default=0.0)

    @property
    def over_limit(self) -> bool:
        return self.elapsed() >= get_settings().max_recording_seconds

    def add(self, message: dict) -> None:
        if self.paused:
            return
        if message.get("mode") == "simulation":
            self.simulated = True  # e.g. a simulated MQTT test device while in hardware mode
        if message.get("device_id"):
            self.devices.add(message["device_id"])
        if message["type"] == "waveform":
            ch, fs = message["channel"], message["fs"]
            self.info.setdefault(ch, {"fs": fs, "unit": message["unit"]})
            buf = self.buffers.setdefault(ch, [])
            buf.extend(message["samples"])
            self.counts[ch] = self.counts.get(ch, 0) + len(message["samples"])
            if len(buf) >= fs * CHUNK_SECONDS:
                self._flush(ch)
        elif message["type"] == "scalars" and time.monotonic() - self.last_scalar >= 1.0:
            self.last_scalar = time.monotonic()
            t = self.elapsed()
            self.scalars += [(t, k, v["value"], v["unit"]) for k, v in message["values"].items()
                             if v.get("value") is not None]

    def _flush(self, ch: str) -> None:
        buf = self.buffers.get(ch)
        if not buf:
            return
        seq = self.seq.get(ch, 0)
        with SessionLocal() as db:
            db.add(WaveformChunk(session_id=self.session_id, channel=ch, seq=seq, count=len(buf),
                                 sample_rate=self.info[ch]["fs"], unit=self.info[ch]["unit"],
                                 data=pack(np.asarray(buf, dtype=float))))
            db.commit()
        self.seq[ch] = seq + 1
        self.buffers[ch] = []

    def stop(self) -> int:
        for ch in list(self.buffers):
            self._flush(ch)
        with SessionLocal() as db:
            row = db.get(ExperimentSession, self.session_id)
            if row is None:
                return self.session_id
            row.ended_at = utcnow()
            if self.simulated:
                row.mode = "simulation"  # any simulated content makes the whole session simulated
            row.duration_s = round(self.elapsed(), 2)
            row.device_uid = ",".join(sorted(self.devices))[:64]
            row.channels = {c: {**self.info[c], "samples": self.counts[c]} for c in self.counts}
            stats: dict[str, dict] = {}
            for _, key, value, unit in self.scalars:
                stats.setdefault(key, {"unit": unit, "values": []})["values"].append(value)
            row.summary = {**row.summary, "scalars": {
                k: {"unit": v["unit"], "mean": float(np.mean(v["values"])), "min": float(min(v["values"])),
                    "max": float(max(v["values"]))} for k, v in stats.items()}}
            db.add_all(ScalarMeasurement(session_id=row.id, t=t, key=k, value=v, unit=u)
                       for t, k, v, u in self.scalars)
            db.commit()
        return self.session_id
