"""Sensor adapter registry.

Each adapter turns one validated JSON reading from a sensor node into the platform's standard live
messages. New sensors are added by registering an adapter, not by changing the acquisition code.
Transport (USB serial today, MQTT for ESP32 gateways) is independent of the adapter.
"""
from dataclasses import dataclass, field
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, StrictInt, model_validator


class MLX90614Reading(BaseModel):
    """Newline-delimited JSON from the MLX90614 firmware (4 Hz sampling, 20-sample buffer, ~1 Hz output)."""

    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    sensor: Literal["MLX90614"]
    # Datasheet ranges: object -70..380 °C, ambient -40..125 °C.
    ambient_c: float = Field(ge=-40, le=125)
    surface_c: float = Field(ge=-70, le=380)
    surface_f: float = Field(ge=-94, le=716)
    minimum_c: float = Field(ge=-70, le=380)
    maximum_c: float = Field(ge=-70, le=380)
    variation_c: float = Field(ge=0, le=450)
    stable: StrictBool
    warmed_up: StrictBool
    samples: StrictInt = Field(ge=1, le=1000)

    @model_validator(mode="after")
    def _consistent(self):
        if self.minimum_c > self.maximum_c:
            raise ValueError("minimum_c is greater than maximum_c")
        if not self.minimum_c - 0.05 <= self.surface_c <= self.maximum_c + 0.05:
            raise ValueError("surface_c is outside the reported minimum/maximum")
        if abs(self.variation_c - (self.maximum_c - self.minimum_c)) > 0.05:
            raise ValueError("variation_c does not equal maximum_c - minimum_c")
        if abs(self.surface_f - (self.surface_c * 9 / 5 + 32)) > 0.5:
            raise ValueError("surface_f does not match surface_c")
        return self


@dataclass
class SensorAdapter:
    sensor: str
    title: str
    sensor_type: str
    interface: str
    sensor_uid: str
    status: Literal["available", "planned"]
    model: type[BaseModel] | None = None
    note: str = ""
    fields: dict[str, str] = field(default_factory=dict)

    def parse(self, obj: dict) -> BaseModel:
        if self.model is None:
            raise ValueError(f"No validated driver for {self.sensor} yet")
        return self.model.model_validate(obj)

    def messages(self, reading: BaseModel, *, device_id: str, mode: str, received_at: datetime, seq: int) -> list[dict]:
        raise NotImplementedError

    def from_text_block(self, block: dict[str, str]) -> dict | None:
        """Optional: convert a human-readable "Label : value" block into the JSON reading format."""
        return None

    def describe(self) -> dict:
        return {"sensor": self.sensor, "title": self.title, "type": self.sensor_type, "interface": self.interface,
                "sensor_uid": self.sensor_uid, "status": self.status, "note": self.note, "fields": self.fields}


def _number(text: str) -> float:
    return float(text.split()[0])


class MLX90614Adapter(SensorAdapter):
    # Labels printed by the "status block" firmware variant (one block per output, separated by dashes).
    TEXT_REQUIRED = ("Ambient Temperature", "Surface Temperature C", "Surface Temperature F", "Minimum Temperature",
                     "Maximum Temperature", "Reading Variation", "Reading Stability", "Thermal Status", "Samples Collected")

    def from_text_block(self, block):
        if not all(k in block for k in self.TEXT_REQUIRED):
            return None
        if block.get("Sensor Status", "ONLINE").strip().upper() != "ONLINE":
            return None  # the firmware says the sensor is not answering: no reading
        try:
            return {
                "sensor": "MLX90614",
                "ambient_c": _number(block["Ambient Temperature"]),
                "surface_c": _number(block["Surface Temperature C"]),
                "surface_f": _number(block["Surface Temperature F"]),
                "minimum_c": _number(block["Minimum Temperature"]),
                "maximum_c": _number(block["Maximum Temperature"]),
                "variation_c": _number(block["Reading Variation"]),
                "stable": block["Reading Stability"].strip().upper() == "STABLE",
                "warmed_up": "WARMING" not in block["Thermal Status"].strip().upper(),
                "samples": int(_number(block["Samples Collected"])),
            }
        except (ValueError, IndexError):
            return None

    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: MLX90614Reading = reading  # type: ignore[assignment]
        stamp = received_at.isoformat() + "Z"
        quality = "valid" if r.stable and r.warmed_up else "poor"
        return [
            {"type": "sensor_reading", "sensor": self.sensor, "sensor_uid": self.sensor_uid, "device_id": device_id,
             "mode": mode, "received_at": stamp, "seq": seq, "data": r.model_dump()},
            {"type": "scalars", "mode": mode, "device_id": device_id, "values": {
                "temperature": {"value": r.surface_c, "unit": "degC", "quality": quality, "source": "MLX90614 skin surface (IR)"},
                "ambient_temperature": {"value": r.ambient_c, "unit": "degC", "quality": "valid", "source": "MLX90614 ambient"},
            }},
            # One averaged value per output line (~1 Hz); exact timestamps are kept in the reading history.
            {"type": "waveform", "channel": "TEMP", "fs": 1.0, "unit": "degC", "samples": [r.surface_c], "seq": seq,
             "mode": mode, "device_id": device_id, "valid": quality == "valid"},
        ]


ADAPTERS: dict[str, SensorAdapter] = {}


def register(adapter: SensorAdapter) -> SensorAdapter:
    ADAPTERS[adapter.sensor.upper()] = adapter
    return adapter


def find(sensor: object) -> SensorAdapter | None:
    return ADAPTERS.get(sensor.upper()) if isinstance(sensor, str) else None


register(MLX90614Adapter(
    sensor="MLX90614", title="DFRobot Gravity MLX90614-DCC infrared thermometer", sensor_type="TEMP", interface="I2C 0x5A",
    sensor_uid="temp-001", status="available", model=MLX90614Reading,
    note="Skin surface temperature by infrared. This is not core body temperature.",
    fields={"ambient_c": "degC", "surface_c": "degC", "surface_f": "degF", "minimum_c": "degC", "maximum_c": "degC",
            "variation_c": "degC", "stable": "bool", "warmed_up": "bool", "samples": "count"},
))

# Planned adapters: listed so the UI and API can show them, but readings are rejected until a
# validated driver and schema exist for the delivered hardware.
for _sensor, _title, _type, _iface, _uid in [
    ("MAX30102", "DFRobot Gravity MAX30102 heart rate and SpO2", "SPO2", "I2C 0x57", "spo2-001"),
    ("GROVE_GSR", "Seeed Grove GSR", "GSR", "analog", "gsr-001"),
    ("DFROBOT_ECG", "DFRobot Gravity analog ECG", "ECG", "analog", "ecg-001"),
    ("GROVE_EMG", "Seeed Grove EMG Detector", "EMG", "analog", "emg-001"),
    ("BIOAMP_EXG", "BioAmp EXG Pill", "EXG", "analog", "exg-001"),
    ("MR60BHA2", "Seeed MR60BHA2 60 GHz radar", "RADAR", "UART", "radar-001"),
]:
    register(SensorAdapter(sensor=_sensor, title=_title, sensor_type=_type, interface=_iface, sensor_uid=_uid,
                           status="planned", note="Adapter planned; readings are rejected until a validated schema exists."))
