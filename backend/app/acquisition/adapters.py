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


class MLX90614DccReading(BaseModel):
    """ESP32 firmware SH_MLX90614 (SH-TEMP-001): one SMBus-checked reading per second after START.

    object_c / object_f are stored as surface_c / surface_f, the names the Temperature Lab and its history use.
    On an I2C or checksum error the firmware sends null values with the error as status.
    """

    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    type: Literal["measurement"]
    device_id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$")
    sensor: Literal["MLX90614-DCC"]
    sequence: StrictInt = Field(ge=0)
    uptime_ms: StrictInt = Field(ge=0)
    ambient_c: float | None = Field(ge=-40, le=125)
    surface_c: float | None = Field(validation_alias="object_c", ge=-70, le=380)
    surface_f: float | None = Field(validation_alias="object_f", ge=-94, le=716)
    status: str = Field(max_length=40)
    calibration: str = Field(default="UNVALIDATED", max_length=20)

    @model_validator(mode="after")
    def _consistent(self):
        values = (self.ambient_c, self.surface_c, self.surface_f)
        if self.status == "OK":
            if any(v is None for v in values):
                raise ValueError("status OK but a temperature is null")
            if abs(self.surface_f - (self.surface_c * 9 / 5 + 32)) > 0.05:
                raise ValueError("object_f does not match object_c")
        elif any(v is not None for v in values):
            raise ValueError(f"status {self.status} but temperatures are present")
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
    aliases: tuple[str, ...] = ()
    device_prefixes: tuple[str, ...] = ()
    # Commands the app may send to this board. Bench-only commands are never listed.
    commands: tuple[str, ...] = ()
    # Store at most one history row per this many seconds (waveform boards send ~10 lines/s).
    history_every_s: float = 0.0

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
                "sensor_uid": self.sensor_uid, "status": self.status, "note": self.note, "fields": self.fields,
                "commands": list(self.commands), "device_prefixes": list(self.device_prefixes)}

    def is_reading(self, obj: dict) -> bool:
        """Readings are untyped (MLX90614) or typed "measurement"; anything else is a device message."""
        return obj.get("type") in (None, "measurement")


def _number(text: str) -> float:
    return float(text.split()[0])


class MLX90614Adapter(SensorAdapter):
    """Arduino Mega JSON/text firmware ("MLX90614") and the ESP32 SH-TEMP-001 firmware ("MLX90614-DCC")."""

    def parse(self, obj):
        if obj.get("sensor") == "MLX90614-DCC" or str(obj.get("device_id", "")).upper().startswith("SH-TEMP-"):
            return MLX90614DccReading.model_validate(obj)
        return MLX90614Reading.model_validate(obj)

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
        stamp = received_at.isoformat() + "Z"
        if isinstance(reading, MLX90614DccReading):
            r2 = reading
            ok = r2.status == "OK"
            out = [
                {"type": "sensor_reading", "sensor": self.sensor, "sensor_uid": self.sensor_uid, "device_id": device_id,
                 "mode": mode, "received_at": stamp, "seq": seq, "data": r2.model_dump()},
                # A failed read is shown as unavailable, never as an old or zero value.
                {"type": "scalars", "mode": mode, "device_id": device_id, "values": {
                    "temperature": {"value": r2.surface_c, "unit": "degC", "quality": "valid" if ok else "invalid",
                                    "source": "MLX90614 object (IR), ESP32"},
                    "ambient_temperature": {"value": r2.ambient_c, "unit": "degC", "quality": "valid" if ok else "invalid",
                                            "source": "MLX90614 ambient"},
                }},
            ]
            if ok:
                out.append({"type": "waveform", "channel": "TEMP", "fs": 1.0, "unit": "degC", "samples": [r2.surface_c],
                            "seq": seq, "mode": mode, "device_id": device_id, "valid": True})
            return out
        r: MLX90614Reading = reading  # type: ignore[assignment]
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
    if not isinstance(sensor, str):
        return None
    key = sensor.upper()
    return ADAPTERS.get(key) or next((a for a in ADAPTERS.values() if key in a.aliases), None)


def find_for(obj: dict) -> SensorAdapter | None:
    """Match a JSON line by its "sensor" field, else by its "device_id" prefix (e.g. SH-EMG-001)."""
    adapter = find(obj.get("sensor"))
    if adapter is None and isinstance(obj.get("device_id"), str):
        did = obj["device_id"].upper()
        adapter = next((a for a in ADAPTERS.values() if any(did.startswith(p) for p in a.device_prefixes)), None)
    return adapter


register(MLX90614Adapter(
    sensor="MLX90614", title="DFRobot Gravity MLX90614-DCC infrared thermometer", sensor_type="TEMP", interface="I2C 0x5A",
    sensor_uid="temp-001", status="available", model=MLX90614Reading, aliases=("MLX90614-DCC",), device_prefixes=("SH-TEMP-",),
    commands=("START", "STOP", "STATUS", "HELP", "READ"),
    note="Skin surface temperature by infrared. This is not core body temperature. Arduino Mega (USB) or ESP32 SH-TEMP-001.",
    fields={"ambient_c": "degC", "surface_c": "degC", "surface_f": "degF", "minimum_c": "degC", "maximum_c": "degC",
            "variation_c": "degC", "stable": "bool", "warmed_up": "bool", "samples": "count"},
))



# ---------------------------------------------------------------------------------------------
# ESP32 biosignal boards (SMART_HEALTH_IOT_CODES firmware). All send one JSON object per line on
# USB serial and Bluetooth SPP at 115200 bps, only after START. Values are raw 12-bit ADC counts
# or ADC-pin volts; the firmware marks them "calibration":"UNVALIDATED", so no physiological unit
# (mV, uS) is derived here.
# ---------------------------------------------------------------------------------------------
ADC = {"ge": 0, "le": 4095}
DEVICE_ID = r"^[A-Za-z0-9][A-Za-z0-9_\-]{0,63}$"


class _Board(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    type: Literal["measurement"]
    device_id: str = Field(pattern=DEVICE_ID)


def _check_extremes(lo: int, hi: int, p2p: int, values: list[int] | None = None, mean: float | None = None) -> None:
    if lo > hi:
        raise ValueError("adc_min is greater than adc_max")
    if p2p != hi - lo:
        raise ValueError("adc_p2p does not equal adc_max - adc_min")
    if values is not None and (min(values) != lo or max(values) != hi):
        raise ValueError("adc_min/adc_max do not match the samples")
    if mean is not None and not lo - 0.01 <= mean <= hi + 0.01:
        raise ValueError("mean is outside adc_min..adc_max")


class _ECGMeasurements(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    adc_min: StrictInt = Field(**ADC)
    adc_max: StrictInt = Field(**ADC)
    adc_mean: float = Field(**ADC)
    adc_p2p: StrictInt = Field(**ADC)
    rail_samples: StrictInt = Field(ge=0)
    adc_input_v_last_est: float = Field(ge=0, le=3.6)
    sensor_output_v_last_est: float = Field(ge=0, le=5.5)
    heart_rate_bpm: float | None = Field(default=None, ge=20, le=300)
    ecg_adc: list[StrictInt] = Field(min_length=1, max_length=1000)


class DFRobotECGReading(_Board):
    sensor: Literal["DFROBOT_SEN0213"]
    sequence: StrictInt = Field(ge=0)
    uptime_ms: StrictInt = Field(ge=0)
    sampling_hz_nominal: float = Field(gt=0, le=4000)
    sampling_hz_observed: float = Field(ge=0, le=8000)
    samples: StrictInt = Field(ge=1, le=1000)
    missed_samples_total: StrictInt = Field(ge=0)
    measurements: _ECGMeasurements
    status: str = Field(max_length=40)
    calibration: str = Field(default="UNVALIDATED", max_length=20)

    @model_validator(mode="after")
    def _consistent(self):
        m = self.measurements
        if len(m.ecg_adc) != self.samples:
            raise ValueError("ecg_adc length does not equal samples")
        if any(not 0 <= v <= 4095 for v in m.ecg_adc):
            raise ValueError("ecg_adc value outside 0..4095")
        _check_extremes(m.adc_min, m.adc_max, m.adc_p2p, m.ecg_adc, m.adc_mean)
        if m.rail_samples > self.samples:
            raise ValueError("rail_samples exceeds samples")
        return self


class _EMGMeasurements(BaseModel):
    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)
    adc_avg: float = Field(**ADC)
    adc_min: StrictInt = Field(**ADC)
    adc_max: StrictInt = Field(**ADC)
    adc_p2p: StrictInt = Field(**ADC)
    ac_rms_adc: float = Field(ge=0, le=4095)
    input_voltage_v: float = Field(ge=0, le=3.6)


class GroveEMGReading(_Board):
    firmware: str = Field(default="", max_length=16)
    mode: Literal["RAW_ADC", "RESISTOR_TEST"]
    sequence: StrictInt = Field(ge=0)
    uptime_ms: StrictInt = Field(ge=0)
    measurements: _EMGMeasurements
    samples: StrictInt = Field(ge=1, le=10000)
    rail_samples: StrictInt = Field(ge=0)
    window_sampling_hz: float = Field(ge=0, le=20000)
    status: str = Field(max_length=40)
    calibration: str = Field(default="UNVALIDATED", max_length=20)

    @model_validator(mode="after")
    def _consistent(self):
        m = self.measurements
        _check_extremes(m.adc_min, m.adc_max, m.adc_p2p, mean=m.adc_avg)
        if self.rail_samples > self.samples:
            raise ValueError("rail_samples exceeds samples")
        return self


class GroveGSRReading(_Board):
    sensor: Literal["GROVE_GSR"]
    gpio: StrictInt | None = Field(default=None, ge=0, le=39)
    sequence: StrictInt = Field(ge=0)
    uptime_ms: StrictInt = Field(ge=0)
    samples: StrictInt = Field(ge=1, le=1000)
    gsr_adc: float = Field(**ADC)
    adc_min: StrictInt = Field(**ADC)
    adc_max: StrictInt = Field(**ADC)
    adc_p2p: StrictInt = Field(**ADC)
    sensor_output_v: float | None = Field(default=None, ge=0, le=3.6)  # null when outside the reliable ADC range
    attenuation_db: Literal[0, 11] | None = None
    rail_samples: StrictInt = Field(ge=0)
    status: str = Field(max_length=40)
    calibration: str = Field(default="UNVALIDATED", max_length=20)

    @model_validator(mode="after")
    def _consistent(self):
        _check_extremes(self.adc_min, self.adc_max, self.adc_p2p, mean=self.gsr_adc)
        if self.rail_samples > self.samples:
            raise ValueError("rail_samples exceeds samples")
        return self


class SEN0518Reading(_Board):
    """DFRobot Gravity SEN0518 (SH-OXI-001): the module's own MCU reports heart rate and SpO2 about every 4 s."""

    sensor: Literal["SEN0518"]
    sequence: StrictInt = Field(ge=0)
    heart_rate_bpm: StrictInt | None = Field(ge=1, le=254)
    spo2_pct: StrictInt | None = Field(ge=1, le=100)
    status: Literal["REPORTED", "MEASUREMENT_NOT_ESTABLISHED", "SENSOR_ERROR"]
    calibration: str = Field(default="UNVALIDATED", max_length=20)

    @model_validator(mode="after")
    def _consistent(self):
        both = self.heart_rate_bpm is not None and self.spo2_pct is not None
        if (self.status == "REPORTED") != both:
            raise ValueError("status REPORTED must come with both values, and only then")
        if self.status == "SENSOR_ERROR" and (self.heart_rate_bpm is not None or self.spo2_pct is not None):
            raise ValueError("SENSOR_ERROR with values")
        return self


class MR60BHA2Reading(_Board):
    """Seeed MR60BHA2 60 GHz radar on a XIAO ESP32-C6 (SH-RESP-001): rates the radar module reports, once a second.

    The firmware sends null for a value older than 3.5 s.
    """

    sensor: Literal["MR60BHA2"]
    sequence: StrictInt = Field(ge=0)
    uptime_ms: StrictInt = Field(ge=0)
    heart_rate_bpm: float | None = Field(gt=0, le=300)
    breaths_per_min: float | None = Field(gt=0, le=120)
    distance_m: float | None = Field(gt=0, le=20)
    status: Literal["NO_RADAR_FRAMES", "WAITING_FOR_RATES", "PARTIAL", "RATES_RECEIVED"]
    streaming: StrictBool = True
    calibration: str = Field(default="UNVALIDATED", max_length=20)

    @model_validator(mode="after")
    def _consistent(self):
        rates = (self.heart_rate_bpm, self.breaths_per_min)
        expected = {0: "WAITING_FOR_RATES", 1: "PARTIAL", 2: "RATES_RECEIVED"}[sum(v is not None for v in rates)]
        if self.status != "NO_RADAR_FRAMES" and self.status != expected:
            raise ValueError(f"status {self.status} does not match the reported rates")
        return self


EXG_RATES = {"ECG": 500, "EEG": 250, "EMG": 1000, "EOG": 250}


class BioAmpEXGReading(_Board):
    mode: Literal["ECG", "EEG", "EMG", "EOG"]
    sequence: StrictInt = Field(ge=0)
    timestamp_us: StrictInt = Field(ge=0)
    sample_rate_hz: StrictInt
    sample_count: StrictInt = Field(ge=1, le=1000)
    adc_min: StrictInt = Field(**ADC)
    adc_max: StrictInt = Field(**ADC)
    adc_p2p: StrictInt = Field(**ADC)
    rail_samples: StrictInt = Field(ge=0)
    zero_samples: StrictInt = Field(ge=0)
    span_us: StrictInt = Field(ge=0)
    missed_samples_est: StrictInt = Field(ge=0)
    queue_drops: StrictInt = Field(ge=0)
    calibration: str = Field(default="UNVALIDATED", max_length=20)
    samples: list[StrictInt] = Field(min_length=1, max_length=1000)

    @model_validator(mode="after")
    def _consistent(self):
        if self.sample_rate_hz != EXG_RATES[self.mode]:
            raise ValueError(f"sample_rate_hz {self.sample_rate_hz} does not match mode {self.mode}")
        if len(self.samples) != self.sample_count:
            raise ValueError("samples length does not equal sample_count")
        if any(not 0 <= v <= 4095 for v in self.samples):
            raise ValueError("sample value outside 0..4095")
        _check_extremes(self.adc_min, self.adc_max, self.adc_p2p, self.samples)
        if self.rail_samples > self.sample_count or self.zero_samples > self.sample_count:
            raise ValueError("rail/zero sample count exceeds sample_count")
        return self


def _reading(adapter: SensorAdapter, r: BaseModel, device_id: str, mode: str, received_at: datetime, seq: int,
             drop: set[str], extra: dict | None = None) -> dict:
    data = {k: v for k, v in r.model_dump().items() if k not in drop}
    if "measurements" in data:
        data["measurements"] = {k: v for k, v in data["measurements"].items() if k not in drop}
    return {"type": "sensor_reading", "sensor": adapter.sensor, "sensor_uid": adapter.sensor_uid, "device_id": device_id,
            "mode": mode, "received_at": received_at.isoformat() + "Z", "seq": seq, "data": {**data, **(extra or {})}}


def _wave(channel: str, fs: float, samples: list, mode: str, device_id: str, seq: int, valid: bool, unit: str = "adc") -> dict:
    return {"type": "waveform", "channel": channel, "fs": fs, "unit": unit, "samples": samples, "seq": seq,
            "mode": mode, "device_id": device_id, "valid": valid}


class DFRobotECGAdapter(SensorAdapter):
    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: DFRobotECGReading = reading  # type: ignore[assignment]
        ok = r.status == "RAW_ACQUISITION"
        return [_reading(self, r, device_id, mode, received_at, seq, {"ecg_adc"}),
                _wave("ECG", r.sampling_hz_nominal, list(r.measurements.ecg_adc), mode, device_id, seq, ok)]


class GroveEMGAdapter(SensorAdapter):
    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: GroveEMGReading = reading  # type: ignore[assignment]
        out = [_reading(self, r, device_id, mode, received_at, seq, set())]
        if r.mode == "RAW_ADC":  # resistor-test windows are bench checks, never plotted as muscle activity
            # One AC-RMS value per 250 ms window: an activity trend, not the raw EMG waveform.
            out.append(_wave("EMG_RMS", 4.0, [r.measurements.ac_rms_adc], mode, device_id, seq,
                             r.status == "RAW_ACQUISITION", unit="adc rms"))
        return out


class GroveGSRAdapter(SensorAdapter):
    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: GroveGSRReading = reading  # type: ignore[assignment]
        # 50 samples at 4 ms -> one mean value every 200 ms (5 Hz).
        return [_reading(self, r, device_id, mode, received_at, seq, set()),
                _wave("GSR", 5.0, [r.gsr_adc], mode, device_id, seq, r.status == "RAW_ACQUISITION")]


class BioAmpEXGAdapter(SensorAdapter):
    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: BioAmpEXGReading = reading  # type: ignore[assignment]
        ok = r.rail_samples == 0 and r.zero_samples < r.sample_count
        return [_reading(self, r, device_id, mode, received_at, seq, {"samples"}),
                _wave(r.mode, float(r.sample_rate_hz), list(r.samples), mode, device_id, seq, ok)]


class SEN0518Adapter(SensorAdapter):
    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: SEN0518Reading = reading  # type: ignore[assignment]
        q = "valid" if r.status == "REPORTED" else "invalid"
        src = "SEN0518 module-reported (unvalidated)"
        return [_reading(self, r, device_id, mode, received_at, seq, set()),
                {"type": "scalars", "mode": mode, "device_id": device_id, "values": {
                    "heart_rate": {"value": r.heart_rate_bpm, "unit": "bpm", "quality": q, "source": src},
                    "spo2": {"value": r.spo2_pct, "unit": "%", "quality": q, "source": src}}}]


class MR60BHA2Adapter(SensorAdapter):
    def messages(self, reading, *, device_id, mode, received_at, seq):
        r: MR60BHA2Reading = reading  # type: ignore[assignment]
        src = "MR60BHA2 radar-reported (unvalidated)"
        def q(v):
            return "valid" if v is not None else "invalid"
        # Radar heart rate is kept apart from the optical (SEN0518) heart rate.
        return [_reading(self, r, device_id, mode, received_at, seq, set()),
                {"type": "scalars", "mode": mode, "device_id": device_id, "values": {
                    "respiration_rate": {"value": r.breaths_per_min, "unit": "br/min", "quality": q(r.breaths_per_min), "source": src},
                    "radar_heart_rate": {"value": r.heart_rate_bpm, "unit": "bpm", "quality": q(r.heart_rate_bpm), "source": src},
                    "radar_distance": {"value": r.distance_m, "unit": "m", "quality": q(r.distance_m), "source": src}}}]


SAFE_COMMANDS = ("START", "STOP", "STATUS", "HELP")
register(DFRobotECGAdapter(
    sensor="DFROBOT_ECG", title="DFRobot Gravity SEN0213 ECG on ESP32 (SH-ECG)", sensor_type="ECG", interface="ESP32 GPIO34 via 2.2k/10k divider",
    sensor_uid="ecg-001", status="available", model=DFRobotECGReading, aliases=("DFROBOT_SEN0213",), device_prefixes=("SH-ECG-",),
    commands=SAFE_COMMANDS + ("READ", "RESET"), history_every_s=1.0,
    note="Raw 12-bit ADC at 250 Hz, uncalibrated. Heart rate is not computed by the firmware.",
))
register(GroveEMGAdapter(
    sensor="GROVE_EMG", title="Seeed Grove EMG Detector on ESP32 (SH-EMG)", sensor_type="EMG", interface="ESP32 GPIO34 (firmware 4.1; older firmware GPIO35)",
    sensor_uid="emg-001", status="available", model=GroveEMGReading, device_prefixes=("SH-EMG-",),
    commands=SAFE_COMMANDS + ("READ", "RESET"), history_every_s=1.0,
    note="Window statistics every 250 ms (100 samples); the trend shown is AC RMS in ADC counts.",
))
register(GroveGSRAdapter(
    sensor="GROVE_GSR", title="Seeed Grove GSR on ESP32 (SH-GSR)", sensor_type="GSR", interface="ESP32 GPIO34",
    sensor_uid="gsr-001", status="available", model=GroveGSRReading, device_prefixes=("SH-GSR-",),
    commands=SAFE_COMMANDS + ("READ",), history_every_s=1.0,
    note="Mean of 50 samples about 5 times a second, ADC counts and ADC-pin volts; not converted to microsiemens.",
))
register(BioAmpEXGAdapter(
    sensor="BIOAMP_EXG", title="BioAmp EXG Pill on ESP32 (SH-EXG)", sensor_type="EXG", interface="ESP32 GPIO34 via 2k/1k divider",
    sensor_uid="exg-001", status="available", model=BioAmpEXGReading, device_prefixes=("SH-EXG-",),
    commands=("ECG", "EEG", "EMG", "EOG") + SAFE_COMMANDS, history_every_s=1.0,
    note="Select ECG (500 Hz), EEG (250 Hz), EMG (1000 Hz) or EOG (250 Hz), then START. Raw ADC, uncalibrated.",
))

register(SEN0518Adapter(
    sensor="SEN0518", title="DFRobot Gravity SEN0518 heart rate and SpO2 module on ESP32 (SH-OXI)", sensor_type="SPO2",
    interface="I2C 0x57 (SDA 21, SCL 22)", sensor_uid="oxi-001", status="available", model=SEN0518Reading,
    device_prefixes=("SH-OXI-",), commands=("START", "STOP", "STATUS"), history_every_s=1.0,
    note="Values computed by the module's own MCU about every 4 s and passed through unchanged. Not validated.",
))
register(MR60BHA2Adapter(
    sensor="MR60BHA2", title="Seeed MR60BHA2 60 GHz radar on XIAO ESP32-C6 (SH-RESP)", sensor_type="RADAR",
    interface="UART radar, USB CDC to the PC", sensor_uid="radar-001", status="available", model=MR60BHA2Reading,
    device_prefixes=("SH-RESP-",), commands=SAFE_COMMANDS, history_every_s=1.0,
    note="Breathing rate, heart rate and distance as reported by the radar module, once a second. Not validated.",
))

# Planned adapters: listed so the UI and API can show them, but readings are rejected until a
# validated driver and schema exist for the delivered hardware.
for _sensor, _title, _type, _iface, _uid in [
    ("MAX30102", "DFRobot Gravity MAX30102 heart rate and SpO2 (raw breakout)", "SPO2", "I2C 0x57", "spo2-001"),
]:
    register(SensorAdapter(sensor=_sensor, title=_title, sensor_type=_type, interface=_iface, sensor_uid=_uid,
                           status="planned", note="Adapter planned; readings are rejected until a validated schema exists."))

ALL_COMMANDS = sorted({c for a in ADAPTERS.values() for c in a.commands})
