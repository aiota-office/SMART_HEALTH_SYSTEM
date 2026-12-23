# MLX90614 over USB serial — Phase 1 physical integration

**Status: tested with the physical sensor** on 2026-12-15. A DFRobot Gravity MLX90614-DCC on an Arduino Mega 2560
on COM9 at 115200 bps sent 2,209 lines; 146 valid readings arrived and were stored, with 0 communication errors.
The board was running the user's status-block firmware (see "Accepted formats").

## Wiring

| MLX90614-DCC (Gravity) | Arduino Mega 2560 |
|---|---|
| VCC | 5V |
| GND | GND |
| SDA | D20 (SDA) |
| SCL | D21 (SCL) |

I²C address 0x5A. Measures **skin surface** temperature by infrared, which is not core body temperature.

## Accepted formats

The serial manager reads one line at a time.

1. **Newline-delimited JSON** (preferred; `firmware/sensor_examples/mlx90614_json`):
   ```json
   {"sensor":"MLX90614","ambient_c":30.81,"surface_c":34.52,"surface_f":94.14,"minimum_c":34.46,
    "maximum_c":34.58,"variation_c":0.12,"stable":true,"warmed_up":true,"samples":20}
   ```
   These are example values only.
2. **Status text blocks**, as printed by the firmware currently on the delivered board. Lines like
   `Surface Temperature : 25.55 C` are collected between dashed separators and converted to the JSON fields above.
   `Sensor Status : OFFLINE` or an incomplete block produces no reading.
3. **AIOTA frames** (`$AW1/$AS1/$AE1`) from the generic node firmware.

Every other line (banners, warnings) is logged in the raw viewer and is not counted as an error.

## Validation

`backend/app/acquisition/adapters.py` (`MLX90614Reading`) checks:
- **Ranges:** the datasheet ranges (object −70…380 °C, ambient −40…125 °C).
- **Field types:** booleans and integers must be real JSON booleans and integers.
- **Internal consistency:**
  - minimum ≤ surface ≤ maximum;
  - variation = maximum − minimum (±0.05);
  - °F matches °C (±0.5).

Rejected lines appear in red in the raw viewer with the reason, and increase the communication error count.

## Behaviour

| Situation | What the app shows |
|---|---|
| Valid readings arriving | values, "Connected · receiving", HARDWARE · USB |
| Connected, no valid reading for 5 s (`AIOTA_STALE_AFTER_SECONDS`) | "Connected · no fresh data"; all values "—" |
| Cable pulled / port vanishes | "Reconnecting…", retried every 2 s; nothing is substituted |
| Simulation mode | simulator values, labelled simulation; hardware readings are never mixed in |
| MOCK port (`AIOTA_MOCK_SERIAL=true`, development only) | a software test device whose readings are labelled simulation |

Readings are stamped with server time (UTC) and stored in `sensor_readings` (batched writes, 30-day retention via
`AIOTA_HISTORY_DAYS`). They are also sent live as `sensor_reading`, `scalars` (temperature) and a ≈1 Hz `TEMP`
waveform, so recording, playback, CSV export and PDF reports work unchanged.

## Running on Windows (backend native — recommended)

```powershell
cd D:\smart_health
.\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

```powershell
cd D:\smart_health\frontend
npm run dev
```

Open http://localhost:5173/lab/temperature, choose **Hardware**, pick the Arduino's COM port, keep 115200, and press
**Connect**. Close the Arduino IDE Serial Monitor first, because only one program can open a COM port at a time.

## Running with the backend in Docker on Windows

Docker Desktop on Windows cannot pass COM ports into Linux containers. Instead, run the native bridge, which reads the
port and publishes each JSON line to MQTT (`aiota/healthlab/v1/devices/<device>/reading`). The backend validates
those lines with the same adapters.

1. In the app, register a device with ID `bridge-com9` (IoT Devices → Register device).
2. Create a Mosquitto account with the same name:
   `docker compose exec mosquitto mosquitto_passwd -b /mosquitto/config/passwd bridge-com9 <password>`, then restart
   the mosquitto container.
3. Run the bridge on Windows:

```powershell
.\.venv\Scripts\python scripts\windows\serial_bridge.py --port COM9 --device bridge-com9 --mqtt-host localhost --mqtt-user bridge-com9 --mqtt-password <password>
```

The bridge forwards JSON lines only, so flash `mlx90614_json` first; status text blocks are parsed only on a direct
USB connection.

## Adding the next sensors

Register an adapter in `adapters.py` with a Pydantic schema and a `messages()` mapping. MAX30102, Grove GSR,
DFRobot ECG, Grove EMG, BioAmp EXG Pill and MR60BHA2 are already listed as **planned**. Until their adapters are
implemented and validated, their readings are rejected rather than shown.
