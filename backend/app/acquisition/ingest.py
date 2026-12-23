"""Validates incoming device data, maintains the registry and forwards it to the hub."""
import logging
import threading
from datetime import timedelta

from pydantic import ValidationError
from sqlalchemy import select

from ..core.db import SessionLocal
from ..models import Device, DeviceEvent, utcnow
from . import protocol
from .hub import hub

log = logging.getLogger("aiota.ingest")

ONLINE_WINDOW = timedelta(seconds=15)


class Ingestor:
    def __init__(self):
        self.lock = threading.Lock()
        self.last_seq: dict[tuple[str, str, str], int] = {}
        self.rejected = 0
        self.accepted = 0

    def handle(self, kind: str, message, connection: str) -> bool:
        """Accepts only registered devices; unknown ones are counted and ignored."""
        with self.lock, SessionLocal() as db:
            device = db.scalar(select(Device).where(Device.device_uid == message.device_id))
            if device is None:
                self.rejected += 1
                log.warning("Rejected data from unregistered device %s", message.device_id)
                return False
            device.last_heartbeat = utcnow()
            device.connection = connection
            device.packets_received += 1
            if kind in ("telemetry", "waveform"):
                key = (message.device_id, message.sensor_id, kind)
                previous = self.last_seq.get(key)
                if previous is not None and 1 < message.sequence - previous < 100000:
                    device.packets_lost += message.sequence - previous - 1
                self.last_seq[key] = message.sequence
                if message.firmware_version:
                    device.firmware_version = message.firmware_version
            elif kind == "status":
                for field in ("firmware_version", "hardware_revision", "ip_address", "rssi", "battery",
                              "uptime_s", "capabilities"):
                    value = getattr(message, field)
                    if value not in (None, "", []):
                        setattr(device, field, value)
            elif kind == "events":
                db.add(DeviceEvent(device_uid=device.device_uid, level=message.level, message=message.message))
            db.commit()
            self.accepted += 1
        self._forward(kind, message)
        return True

    def handle_raw(self, topic: str, payload: bytes) -> bool:
        """MQTT entry point. The topic's device id must match the payload's."""
        parts = topic.split("/")
        prefix = protocol.TOPIC_PREFIX.split("/")
        if len(parts) != len(prefix) + 2 or parts[: len(prefix)] != prefix or len(payload) > 65536:
            return False
        device_id, kind = parts[-2], parts[-1]
        if kind == "reading":
            return self.handle_reading(device_id, payload)
        model = protocol.MODELS.get(kind)
        if model is None:
            return False
        try:
            message = model.model_validate_json(payload)
        except (ValidationError, ValueError) as exc:
            self.rejected += 1
            log.warning("Invalid payload on %s: %s", topic, str(exc)[:200])
            return False
        if message.device_id != device_id:
            self.rejected += 1
            return False
        return self.handle(kind, message, "mqtt")

    def handle_reading(self, device_id: str, payload: bytes) -> bool:
        """Adapter JSON (the same format as USB serial) published by an ESP32 gateway."""
        import json

        from pydantic import ValidationError

        from . import adapters, readings

        try:
            obj = json.loads(payload)
            adapter = adapters.find(obj.get("sensor")) if isinstance(obj, dict) else None
            if adapter is None or adapter.model is None:
                raise ValueError("unknown or planned sensor")
            reading = adapter.parse(obj)
        except (ValueError, ValidationError, AttributeError) as exc:
            self.rejected += 1
            log.warning("Invalid reading from %s: %s", device_id, str(exc)[:200])
            return False
        with SessionLocal() as db:
            if not db.scalar(select(Device.id).where(Device.device_uid == device_id)):
                self.rejected += 1
                return False
        self.accepted += 1
        mode = "simulation" if obj.get("mode") == "simulation" else "hardware"
        readings.accept(adapter, reading, device_id=device_id, mode=mode)
        return True

    def _forward(self, kind: str, m) -> None:
        if kind == "waveform":
            # Only the first channel is displayed live; channels are interleaved in the payload.
            hub.publish_threadsafe({
                "type": "waveform", "channel": m.sensor_type, "fs": m.sample_rate, "unit": m.unit,
                "samples": m.samples[:: m.channel_count], "seq": m.sequence, "mode": m.mode,
                "device_id": m.device_id, "valid": m.valid,
            })
        elif kind == "telemetry":
            hub.publish_threadsafe({
                "type": "scalars", "mode": m.mode, "device_id": m.device_id,
                "values": {k: {"value": v.value, "unit": v.unit, "quality": m.signal_quality.status}
                           for k, v in m.measurements.items()},
            })
        elif kind == "events":
            hub.publish_threadsafe({"type": "device_event", "device_id": m.device_id, "level": m.level,
                                    "message": m.message})


ingestor = Ingestor()
