# ESP32 biosignal boards: ECG, EMG, GSR, BioAmp EXG

**Status (2026-12-24):**
- **Implemented and tested in software.** The tests use your firmware's exact line formats and a mock BioAmp board
  that answers commands.
- **Not yet tested with the physical boards.** The four paired Bluetooth ports (COM16 to COM19) were not reachable,
  because the boards were off or out of range.

## How it works

The app reads the boards with the same serial manager as the MLX90614.
- **Ports:** any COM port works, whether a USB cable or a paired **Bluetooth SPP** port.
- **Board recognition:** each line is matched to an adapter by its `sensor` field (ECG, GSR) or its `device_id`
  prefix (`SH-ECG-`, `SH-EMG-`, `SH-GSR-`, `SH-EXG-`).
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

All values are **uncalibrated 12-bit ADC counts or ADC-pin volts**, which the firmware marks
`"calibration":"UNVALIDATED"`. The app does not convert them to mV or µS.
- **History:** the summary statistics are stored at most once per second per board.
- **Full-rate samples:** these are kept only when you record a session.

## Commands

The **Board control** card sends `START`, `STOP`, `STATUS`, `READ` and `HELP`, plus `RESET` for the ECG and EMG
boards and the four mode commands for the BioAmp. Each command goes only to a board whose adapter allows it.
Disconnecting sends `STOP` first, as your plot scripts do.

The bench-only commands `TEST` (EMG), `LOOP25`, `DIAG`, `LOW`, `WIDE` and `PIN34/35` (GSR) are not available in
the app, because they need the sensor disconnected.

If a Bluetooth board is switched off, its outgoing port may still open but will not accept data. The command then
fails after 2 s with "is it powered on and in Bluetooth range?"; nothing hangs.

## Using it

1. Power the board, which must already be paired in Windows Bluetooth settings.
2. Start the servers:

```powershell
cd D:\smart_health; .\.venv\Scripts\python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

```powershell
cd D:\smart_health\frontend; npm run dev
```

3. Open http://localhost:5173/lab/biosignals and switch to **Hardware**.
4. Choose the board's **outgoing** Bluetooth COM port, the same one your plot scripts use (for example COM17), keep
   115200, and press **Connect**.
5. Press **STATUS** if the board is not identified within a few seconds.
6. For the BioAmp, choose ECG, EEG, EMG or EOG. Then press **Start**.
7. Record a session from the waveform card. Recordings, playback, CSV export and PDF reports work as for any channel.

Close the matching plot script or serial monitor first, because only one program can open a COM port at a time.

## Safety

From the firmware comments, and enforced as warnings in the app: **never attach electrodes to a person while the
board is connected to a computer or charger by USB cable.** When the link is USB, the page shows a prominent warning.
Body-connected work needs isolated battery power, the Bluetooth link and a qualified safety review. This is
educational raw data, not a medical measurement.

## Development without hardware

With `AIOTA_MOCK_SERIAL=true` in `.env`, the port list gains `MOCK-EXG`. It is a software BioAmp board that answers
the mode commands and START/STOP with correctly formatted frames. Its readings are labelled simulation.
