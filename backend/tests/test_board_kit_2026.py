"""Boards from the 2026-12 Smart Health IoT kit: exact lines as printed by its firmware (snprintf formats copied).

SH-TEMP-001 (MLX90614-DCC on ESP32), SH-OXI-001 (SEN0518), SH-GSR-001 (no gpio/attenuation fields any more),
SH-EMG-001 firmware 4.1 on GPIO34, SH-ECG-001 V2 with 100-sample frames, SH-RESP-001 (MR60BHA2 radar).
"""
import json
from datetime import datetime

import pytest

from app.acquisition import adapters
from app.acquisition.serial_service import SerialManager

WHEN = datetime(2026, 12, 28)


def msgs_for(line: str):
    obj = json.loads(line)
    adapter = adapters.find_for(obj)
    assert adapter is not None, line
    return adapter, adapter.messages(adapter.parse(obj), device_id="usb-com3", mode="hardware", received_at=WHEN, seq=1)


def scalars(msgs) -> dict:
    return next(m for m in msgs if m["type"] == "scalars")["values"]


# --- SH_MLX90614/sensor.h measure()
TEMP_OK = ('{"type":"measurement","device_id":"SH-TEMP-001","sensor":"MLX90614-DCC","sequence":5,"uptime_ms":9021,'
           '"ambient_c":24.31,"object_c":33.87,"object_f":92.97,"status":"OK","bluetooth_connected":false,'
           '"calibration":"UNVALIDATED","clinical_use":false}')
TEMP_ERR = ('{"type":"measurement","device_id":"SH-TEMP-001","sensor":"MLX90614-DCC","sequence":6,"uptime_ms":10021,'
            '"ambient_c":null,"object_c":null,"object_f":null,"status":"PEC_ERROR","bluetooth_connected":false,'
            '"calibration":"UNVALIDATED","clinical_use":false}')
# --- SEN0518.ino loop()
OXI_OK = ('{"type":"measurement","device_id":"SH-OXI-001","sensor":"SEN0518","sequence":13,"heart_rate_bpm":74,'
          '"spo2_pct":97,"status":"REPORTED","calibration":"UNVALIDATED","clinical_use":false}')
OXI_WAIT = ('{"type":"measurement","device_id":"SH-OXI-001","sensor":"SEN0518","sequence":14,"heart_rate_bpm":94,'
            '"spo2_pct":null,"status":"MEASUREMENT_NOT_ESTABLISHED","calibration":"UNVALIDATED","clinical_use":false}')
# --- GSR_GPIO34_BT/sensor.h sampleGSR()
GSR_NEW = ('{"type":"measurement","device_id":"SH-GSR-001","sensor":"GROVE_GSR","sequence":12,"uptime_ms":8800,"samples":50,'
           '"gsr_adc":2210.46,"adc_min":2190,"adc_max":2236,"adc_p2p":46,"sensor_output_v":1.8934,"rail_samples":0,'
           '"status":"RAW_ACQUISITION","bluetooth_connected":false,"calibration":"UNVALIDATED","clinical_use":false}')
# --- Grove_EMG_V41/sensor.h readWindow()
EMG_41 = ('{"type":"measurement","device_id":"SH-EMG-001","firmware":"4.1","mode":"RAW_ADC","sequence":3,"uptime_ms":5000,"gpio":34,'
          '"measurements":{"adc_avg":1843.21,"adc_min":1702,"adc_max":1990,"adc_p2p":288,"ac_rms_adc":41.37,"input_voltage_v":1.5120},'
          '"samples":100,"rail_samples":0,"window_sampling_hz":905.3,"bluetooth_connected":true,"status":"RAW_ACQUISITION",'
          '"measurement_valid":false,"calibration":"UNVALIDATED","clinical_use":false}')
# --- MR60BHA2_Standalone/sensor.h report()
RESP_OK = ('{"type":"measurement","device_id":"SH-RESP-001","sensor":"MR60BHA2","sequence":40,"uptime_ms":41000,'
           '"heart_rate_bpm":71.00,"breaths_per_min":15.00,"distance_m":0.62,"status":"RATES_RECEIVED",'
           '"bluetooth_connected":false,"streaming":true,"calibration":"UNVALIDATED","clinical_use":false}')
RESP_NONE = ('{"type":"measurement","device_id":"SH-RESP-001","sensor":"MR60BHA2","sequence":2,"uptime_ms":2000,'
             '"heart_rate_bpm":null,"breaths_per_min":null,"distance_m":null,"status":"NO_RADAR_FRAMES",'
             '"bluetooth_connected":false,"streaming":true,"calibration":"UNVALIDATED","clinical_use":false}')


def ecg_v2_line() -> str:
    """SH_ECG_ESP32_V2/sensor.h sendFrame(): 100 samples, measurements block, uptime as %llu."""
    raw = [2000 + (i * 13) % 90 for i in range(100)]
    lo, hi = min(raw), max(raw)
    head = ('{"schema_version":"1.0","firmware_version":"2.0","type":"measurement","device_id":"SH-ECG-001",'
            '"sensor":"DFROBOT_SEN0213","sequence":9,"uptime_ms":36000,"bluetooth_connected":false,"sampling_hz_nominal":250,'
            '"sampling_hz_observed":249.98,"sampling_hz_effective":249.90,"samples":100,"samples_total":900,'
            '"missed_samples_total":0,"dropped_packets_total":0,'
            f'"measurements":{{"adc_min":{lo},"adc_max":{hi},"adc_mean":{sum(raw) / 100:.2f},"adc_p2p":{hi - lo},'
            '"rail_samples":0,"adc_input_v_last_est":1.6400,"sensor_output_v_last_est":1.9988,"heart_rate_bpm":null,"ecg_adc":[')
    return head + ",".join(map(str, raw)) + ']},"status":"RAW_ACQUISITION","measurement_valid":false,"calibration":"UNVALIDATED","clinical_use":false}'


def test_esp32_temperature_board_keeps_the_temperature_lab_field_names():
    adapter, msgs = msgs_for(TEMP_OK)
    assert adapter.sensor == "MLX90614"
    data = next(m for m in msgs if m["type"] == "sensor_reading")["data"]
    assert (data["surface_c"], data["surface_f"], data["ambient_c"], data["status"]) == (33.87, 92.97, 24.31, "OK")
    assert scalars(msgs)["temperature"]["value"] == 33.87
    wave = next(m for m in msgs if m["type"] == "waveform")
    assert (wave["channel"], wave["samples"]) == ("TEMP", [33.87])


def test_temperature_read_error_is_unavailable_not_zero():
    _, msgs = msgs_for(TEMP_ERR)
    s = scalars(msgs)
    assert s["temperature"]["value"] is None and s["temperature"]["quality"] == "invalid"
    assert not any(m["type"] == "waveform" for m in msgs)


def test_oximeter_module_values_pass_through_and_missing_ones_stay_null():
    adapter, msgs = msgs_for(OXI_OK)
    assert adapter.sensor == "SEN0518"
    s = scalars(msgs)
    assert (s["heart_rate"]["value"], s["spo2"]["value"], s["spo2"]["quality"]) == (74, 97, "valid")
    _, msgs = msgs_for(OXI_WAIT)
    s = scalars(msgs)
    assert s["spo2"]["value"] is None and s["heart_rate"]["quality"] == "invalid"


def test_radar_rates_are_separate_from_the_optical_heart_rate():
    adapter, msgs = msgs_for(RESP_OK)
    assert adapter.sensor == "MR60BHA2"
    s = scalars(msgs)
    assert "heart_rate" not in s
    assert (s["respiration_rate"]["value"], s["radar_heart_rate"]["value"], s["radar_distance"]["value"]) == (15.0, 71.0, 0.62)
    _, msgs = msgs_for(RESP_NONE)
    assert all(v["value"] is None for v in scalars(msgs).values())


@pytest.mark.parametrize("line,sensor,channel,n", [
    (GSR_NEW, "GROVE_GSR", "GSR", 1),
    (EMG_41, "GROVE_EMG", "EMG_RMS", 1),
    (ecg_v2_line(), "DFROBOT_ECG", "ECG", 100),
])
def test_updated_biosignal_firmware_is_accepted(line, sensor, channel, n):
    adapter, msgs = msgs_for(line)
    assert adapter.sensor == sensor
    wave = next(m for m in msgs if m["type"] == "waveform")
    assert (wave["channel"], len(wave["samples"])) == (channel, n)


@pytest.mark.parametrize("bad", [
    TEMP_OK.replace('"object_f":92.97', '"object_f":80.00'),                 # F does not match C
    TEMP_OK.replace('"object_c":33.87', '"object_c":null'),                  # OK with a missing value
    TEMP_ERR.replace('"ambient_c":null', '"ambient_c":24.0'),                # error with a value
    OXI_OK.replace('"spo2_pct":97', '"spo2_pct":140'),                       # impossible SpO2
    OXI_OK.replace('"spo2_pct":97', '"spo2_pct":null'),                      # REPORTED without both values
    OXI_WAIT.replace('"MEASUREMENT_NOT_ESTABLISHED"', '"REPORTED"'),
    RESP_OK.replace('"breaths_per_min":15.00', '"breaths_per_min":null'),    # RATES_RECEIVED with a missing rate
    RESP_OK.replace('"distance_m":0.62', '"distance_m":-1'),
])
def test_inconsistent_kit_lines_are_rejected(bad):
    m = SerialManager(opener=lambda *a: None)
    m.port, m.device_uid = "COM80", "usb-com80"
    assert m.process_line(bad) == "invalid"


def test_new_boards_accept_only_their_safe_commands():
    assert adapters.find("SEN0518").commands == ("START", "STOP", "STATUS")
    assert set(adapters.find("MR60BHA2").commands) == {"START", "STOP", "STATUS", "HELP"}
    assert "READ" in adapters.find("MLX90614").commands
    for a in adapters.ADAPTERS.values():
        assert not any(c.startswith("WIFI") for c in a.commands)  # Wi-Fi setup has its own checked endpoint
