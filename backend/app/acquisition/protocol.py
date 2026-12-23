"""Versioned sensor protocol: MQTT JSON payloads and the compact serial frame used by firmware."""
import base64
from datetime import datetime
from typing import Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = 1
TOPIC_PREFIX = "aiota/healthlab/v1/devices"
ID_PATTERN = r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$"
Mode = Literal["hardware", "simulation"]
SensorType = Literal["ECG", "EEG", "EMG", "EOG", "PCG", "PPG", "RESP", "GSR", "TEMP", "NIBP", "BIOZ", "DUST",
                     "HR", "SPO2", "RADAR"]


class _Base(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    schema_version: Literal[1]
    device_id: str = Field(pattern=ID_PATTERN)


class Measurement(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    value: float
    unit: str = Field(max_length=16)


class Quality(BaseModel):
    status: Literal["valid", "poor", "invalid"] = "valid"
    issues: list[str] = []


class Telemetry(_Base):
    sensor_id: str = Field(pattern=ID_PATTERN)
    sensor_type: SensorType
    sequence: int = Field(ge=0)
    timestamp: datetime | None = None
    mode: Mode
    measurements: dict[str, Measurement] = Field(min_length=1, max_length=16)
    signal_quality: Quality = Quality()
    firmware_version: str = Field(default="", max_length=32)


class Waveform(_Base):
    sensor_id: str = Field(pattern=ID_PATTERN)
    sensor_type: SensorType
    sequence: int = Field(ge=0)
    start_timestamp: datetime | None = None
    mode: Mode
    sample_rate: float = Field(gt=0, le=20000)
    channel_count: int = Field(default=1, ge=1, le=8)
    adc_resolution_bits: int | None = Field(default=None, ge=1, le=32)
    unit: str = Field(max_length=16)
    calibration_profile_id: int | None = None
    valid: bool = True
    samples: list[float] | None = Field(default=None, max_length=4096)
    samples_b64: str | None = Field(default=None, max_length=32768)  # little-endian int16
    scale: float = 1.0
    firmware_version: str = Field(default="", max_length=32)

    @model_validator(mode="after")
    def _payload(self):
        if (self.samples is None) == (self.samples_b64 is None):
            raise ValueError("Provide exactly one of samples or samples_b64")
        if self.samples_b64 is not None:
            raw = base64.b64decode(self.samples_b64, validate=True)
            if len(raw) % 2:
                raise ValueError("samples_b64 length must be a multiple of 2 bytes")
            self.samples = (np.frombuffer(raw, dtype="<i2") * self.scale).astype(float).tolist()
        if not self.samples or len(self.samples) % self.channel_count:
            raise ValueError("Sample count must be a non-zero multiple of channel_count")
        return self


class Status(_Base):
    online: bool = True
    firmware_version: str = Field(default="", max_length=32)
    hardware_revision: str = Field(default="", max_length=32)
    controller: str = Field(default="", max_length=40)
    ip_address: str = Field(default="", max_length=64)
    rssi: int | None = Field(default=None, ge=-127, le=0)
    battery: float | None = Field(default=None, ge=0, le=100)
    uptime_s: int | None = Field(default=None, ge=0)
    capabilities: list[str] = Field(default_factory=list, max_length=20)


class Event(_Base):
    level: Literal["info", "warning", "error"] = "info"
    message: str = Field(max_length=400)


MODELS = {"telemetry": Telemetry, "waveform": Waveform, "status": Status, "events": Event}


class FrameError(ValueError):
    pass


def checksum(body: str) -> int:
    value = 0
    for ch in body.encode("ascii"):
        value ^= ch
    return value


def encode_frame(body: str) -> str:
    return f"${body}*{checksum(body):02X}"


def parse_frame(line: str) -> dict:
    """Serial frames (see firmware/shared_protocol/README.md):

    $AW1,<device>,<type>,<seq>,<millis>,<fs>,<unit>,<s1;s2;...>*CS    waveform batch
    $AS1,<device>,<type>,<seq>,<millis>,<key>,<value>,<unit>,<status>*CS    scalar
    $AE1,<device>,<level>,<message>*CS    event
    """
    line = line.strip()
    if not line.startswith("$") or "*" not in line or len(line) > 4096:
        raise FrameError("Not a frame")
    body, _, received = line[1:].rpartition("*")
    try:
        if int(received, 16) != checksum(body):
            raise FrameError("Checksum mismatch")
        parts = body.split(",")
        kind = parts[0]
        if kind == "AW1" and len(parts) == 8:
            _, device, stype, seq, _millis, fs, unit, data = parts
            msg = Waveform(schema_version=1, device_id=device, sensor_id=f"{device}-{stype.lower()}",
                           sensor_type=stype, sequence=int(seq), mode="hardware", sample_rate=float(fs),
                           unit=unit, samples=[float(v) for v in data.split(";")])
            return {"kind": "waveform", "message": msg}
        if kind == "AS1" and len(parts) == 9:
            _, device, stype, seq, _millis, key, value, unit, status = parts
            msg = Telemetry(schema_version=1, device_id=device, sensor_id=f"{device}-{stype.lower()}",
                            sensor_type=stype, sequence=int(seq), mode="hardware",
                            measurements={key: {"value": float(value), "unit": unit}},
                            signal_quality={"status": status})
            return {"kind": "telemetry", "message": msg}
        if kind == "AE1" and len(parts) == 4:
            _, device, level, message = parts
            return {"kind": "events", "message": Event(schema_version=1, device_id=device, level=level,
                                                       message=message)}
    except FrameError:
        raise
    except (ValueError, UnicodeError) as exc:
        raise FrameError(f"Invalid frame: {exc}") from exc
    raise FrameError("Unknown frame type or field count")
