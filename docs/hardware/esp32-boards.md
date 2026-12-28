# ESP32 sensor boards: temperature, oximeter, GSR, EMG, ECG, BioAmp EXG, radar

**2026-12-28: firmware updated to the Smart Health IoT kit** (seven board types, `firmware/esp32_boards/`). New:
SH-TEMP-001 (MLX90614 on ESP32), SH-OXI-001 (SEN0518 oximeter module), SH-RESP-001 (MR60BHA2 radar on a XIAO ESP32-C6);
EMG moved to GPIO34; ECG V2 sends 100 samples per line; GSR no longer sends `gpio`/`attenuation_db`. All formats are
covered by `backend/tests/test_board_kit_2026.py` (software only). Boards can be programmed from the website: see
`firmware-upload.md`.

**Status (2026-12-24, older firmware):**
- **Grove GSR (SH-GSR-001): tested with the physical board over USB (COM3, CP210x).**
  - The board identified itself and a single READ was accepted (ADC mean 2906, 2.511 V).
  - A Start/Stop run gave 81 valid readings and 0 communication errors, with the live trace verified.
  - Disconnecting sent STOP.
- **ECG, EMG and BioAmp boards:** tested in software only. The tests use the exact firmware line formats and a mock
  BioAmp board.
- **Bluetooth and Wi-Fi links:** Bluetooth is implemented; Wi-Fi is implemented and tested with a TCP stand-in
  board. Neither has been tried yet with a physical board.

## How it works

The app reads the boards with the same serial manager as the MLX90614.
- **Ports:** any COM port works, whether a USB cable or a paired **Bluetooth SPP** port.
- **Board recognition:** each line is matched to an adapter by its `sensor` field or its `device_id` prefix
  (`SH-TEMP-`, `SH-OXI-`, `SH-GSR-`, `SH-EMG-`, `SH-ECG-`, `SH-EXG-`, `SH-RESP-`).
- **Validation:** each line is checked against a strict schema in `backend/app/acquisition/adapters.py`. For example:
  - the sample count must match the array;
  - `adc_min` and `adc_max` must equal the extremes of the samples;
  - `adc_p2p` must equal max − min;
  - the BioAmp sample rate must match its mode.
- **Rejected lines** are shown in red in the raw viewer, with the reason.
- **Board messages** (boot, status, ack, help, error lines) are logged. They set the board ID and its streaming
  state, and are not counted as errors.

| Board | Live channel | Notes |
|---|---|---|
| DFRobot SEN0213 ECG | `ECG`, 250 Hz raw ADC | The firmware sends `heart_rate_bpm: null`, so the app shows no heart rate |
| Grove EMG | `EMG_RMS`, one value per 250 ms window | An AC-RMS activity trend, not the raw EMG. `RESISTOR_TEST` windows are not plotted |
| Grove GSR | `GSR`, 5 Hz ADC mean | `sensor_output_v` is null outside the reliable range; status shows why |
| BioAmp EXG | `ECG` / `EEG` / `EMG` / `EOG` at 500 / 250 / 1000 / 250 Hz | Choose the mode, then press Start |
| MLX90614 on ESP32 (SH-TEMP-001) | `TEMP` and the Temperature Lab | Object temperature is stored as `surface_c`; a failed I2C read is shown as unavailable |
| SEN0518 oximeter (SH-OXI-001) | heart rate and SpO₂ values | Computed by the module itself, about every 4 s; `null` means not established |
| MR60BHA2 radar (SH-RESP-001) | breathing rate, radar heart rate, distance | Kept apart from the optical heart rate. USB link only (its BLE link is not supported by the app) |

All values are **uncalibrated 12-bit ADC counts or ADC-pin volts**, which the firmware marks
`"calibration":"UNVALIDATED"`. The app does not convert them to mV or µS.
- **History:** the summary statistics are stored at most once per second per board.
- **Full-rate samples:** these are kept only when you record a session.

## Choosing the link

The **Hardware connection** card has three tabs.

| Tab | What to pick |
|---|---|
| **USB** | The board's USB serial port (for example `COM3 — USB (Silicon Labs CP210x)`) |
| **Bluetooth** | The board's **outgoing** port, listed with its name (for example `COM16 — Bluetooth outgoing → SH-EXG-001`) |
| **Wi-Fi** | The board's IP address (or `sh-gsr-001.local`) and port `3333` |

Windows creates **two** COM ports for every paired Bluetooth board. The app tells them apart from the Bluetooth
address in each port's hardware ID, and takes the board names from the Windows pairing list:
- **Outgoing** ports carry the board's address. The PC connects out to the board; this is the port to use, the same
  as with your plot scripts.
- **Incoming** ports carry an all-zero address. The PC waits there for a board to connect to it. The firmware never
  does that, so these ports are listed for information only.

On this PC on 2026-12-24:
- COM16 was the outgoing port for SH-EXG-001.
- COM19 was the outgoing port for SH-GSR-001.
- COM17 and COM18 were incoming.
- SH-ECG-001 was paired but had no COM port assigned. Add one in Windows: Bluetooth settings → More Bluetooth
  options → COM Ports → Add → Outgoing.

## Wi-Fi

Every sketch includes `aiota_wifi.h`. Wi-Fi stays off until a network is stored on the board.

1. Upload the firmware (website **Firmware Upload**, or the Arduino IDE with **Huge APP** partitions).
2. Connect the board by USB, then on the Firmware Upload page use **Wi-Fi setup → Save to board**. The board keeps
   the network in its own memory (NVS). A git-ignored `wifi_secrets.h` in the sketch folder is the fallback when
   nothing is stored.
3. When the board joins the network it sends a line like this:
   ```json
   {"type":"wifi","device_id":"SH-GSR-001","ip":"192.168.1.57","port":3333,"hostname":"sh-gsr-001.local"}
   ```
   The Wi-Fi tab then offers **Use it** for that address.
4. Disconnect USB, then connect over Wi-Fi. The board keeps USB and Bluetooth working as well.

About the Wi-Fi link:
- The board serves the same JSON lines on TCP port 3333 and takes the same commands, with one client at a time.
- If the network drops, the board reconnects in the background and acquisition is never blocked.
- **Security:** the link is not encrypted, so use it only on a trusted lab network. Set an access token in Wi-Fi
  setup (or `WIFI_TOKEN` in `wifi_secrets.h`) and the same value as `AIOTA_WIFI_TOKEN` in the app's `.env`. The app
  then sends `AUTH <token>` first, and the board refuses clients without it. Wi-Fi settings can be changed only over
  USB, never over the Wi-Fi link.
- Bench-only commands (such as `LOOP25`) stay USB-only.

## Commands

The **Board control** card sends `START`, `STOP`, `STATUS`, `READ` and `HELP`, plus `RESET` for the ECG and EMG
boards and the four mode commands for the BioAmp. Each command goes only to a board whose adapter allows it.
Disconnecting sends `STOP` first, as your plot scripts do.

The bench-only commands `TEST` (EMG), `LOOP25`, `DIAG`, `LOW`, `WIDE` and `PIN34/35` (GSR) are not available in
the app, because they need the sensor disconnected.

If a Bluetooth board is switched off, its outgoing port may still open but will not accept data. The command then
fails after 2 s with "is it powered on and in Bluetooth range?"; nothing hangs.

## Using it

1. Power the board. For Bluetooth it must already be paired in Windows; for Wi-Fi it must be running the Wi-Fi
   build.
2. Start the servers:

```powershell
cd D:\smart_health; .\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

```powershell
cd D:\smart_health\frontend; npm run dev
```

3. Open http://localhost:5173/lab/biosignals.
4. In the connection card, choose the **USB**, **Bluetooth** or **Wi-Fi** tab and pick the port or address. Keep
   115200 for serial, then press **Connect**. The page switches to **Hardware** mode when the board connects
   (board readings are never drawn in Simulation mode) and remembers the port for next time.
5. Press **STATUS** if the board is not identified within a few seconds.
6. For the BioAmp, choose ECG, EEG, EMG or EOG. Then press **Start**.
7. Record a session from the waveform card. Recordings, playback, CSV export and PDF reports work as for any channel.

Close the matching plot script or serial monitor first, because only one program can open a COM port at a time.

### Troubleshooting

| Symptom | Cause and fix |
|---|---|
| Bluetooth port "did not answer" after about 10 s | Windows reports a board it cannot page as a *semaphore timeout*. The app retries once. Check that the board is on, within a few metres and not connected to a phone or plot script. An ESP32 sometimes stops accepting Bluetooth connections after a link drops uncleanly: press its **EN/RESET** button, wait 3 s and connect again. |
| Connected, but "board readings are not shown" | The page is in Simulation mode. Switch to **Hardware** (connecting does this automatically). |
| Waveform is a flat line at 0 with a "reads about 0 V" warning | Data is arriving, but the board's input pin is at 0 V (ADC 0, signal status "low limit"). The sensor is unplugged, unpowered or wired to the wrong pin. This is the sensor's output, not a software fault. |

## Safety

From the firmware comments, and enforced as warnings in the app: **never attach electrodes to a person while the
board is connected to a computer or charger by USB cable.** When the link is USB, the page shows a prominent warning.
Body-connected work needs isolated battery power, the Bluetooth link and a qualified safety review. This is
educational raw data, not a medical measurement.

## Development without hardware

With `AIOTA_MOCK_SERIAL=true` in `.env`, the port list gains `MOCK-EXG`. It is a software BioAmp board that answers
the mode commands and START/STOP with correctly formatted frames. Its readings are labelled simulation.
