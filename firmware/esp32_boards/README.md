# SMART HEALTH IoT ESP32 sensor boards

Firmware and bench plot scripts for the four ESP32-WROOM-32 boards, copied from the project's
`IOT HEALTH MONITORING SYSTEM/CODES` folder. Each board prints one JSON object per line on USB serial and Bluetooth
SPP at 115200 bps, but only after it receives a command.

| Folder | Device ID | Sensor and pin | Output |
|---|---|---|---|
| `ECG/` | SH-ECG-001 | DFRobot SEN0213, GPIO34 via a 2.2 kΩ/10 kΩ divider | 25 raw ADC samples per line at 250 Hz |
| `EMG/` | SH-EMG-001 | Seeed Grove EMG, GPIO35 | window statistics every 250 ms |
| `GSR_GPIO34_Check/` | SH-GSR-001 | Seeed Grove GSR, GPIO34 | mean of 50 samples about 5× per second |
| `BioAmp_ESP32/` | SH-EXG-001 | BioAmp EXG Pill, GPIO34 via a 2 kΩ/1 kΩ divider | ECG 500 / EEG 250 / EMG 1000 / EOG 250 Hz frames, 100 ms each |

**Wi-Fi (optional):** each sketch folder has `aiota_wifi.h` and `wifi_secrets.example.h`.
- **To enable:** copy the example to `wifi_secrets.h`, then use the **Huge APP** partition scheme.
- **What it does:** the board serves the same JSON on TCP port 3333 and announces its IP over USB and Bluetooth.
- **Without `wifi_secrets.h`:** the sketches compile and behave exactly as the originals.

The web app reads them in **Biosignal Lab** (`/lab/biosignals`); see `docs/hardware/esp32-boards.md`.

Safety, from the firmware comments: never attach body electrodes while the board is connected to a computer or
charger by cable. Use isolated battery power and the Bluetooth link for body-connected experiments.
