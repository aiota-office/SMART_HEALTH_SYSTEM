# SMART HEALTH IoT ESP32 sensor boards

Firmware for the seven board types of the Smart Health IoT kit (2026-12 update, from
`Smart_Health_IoT_Website_Integration.zip`). Each board prints one JSON object per line on USB serial and Bluetooth at
115200 bps after it receives `START` (the radar streams by default). One sensor per board; give every board its own
port.

| Folder | Device ID | Board | Sensor and pins | Output |
|---|---|---|---|---|
| `SH_MLX90614/` | SH-TEMP-001 | ESP32 Dev Module | MLX90614, I2C SDA 21 / SCL 22, 0x5A | object and ambient °C once a second, SMBus checksum |
| `SEN0518/` | SH-OXI-001 | ESP32 Dev Module | DFRobot SEN0518 (onboard MCU), I2C 0x57 | heart rate and SpO₂ from the module about every 4 s |
| `GSR_GPIO34_BT/` | SH-GSR-001 | ESP32 Dev Module | Grove GSR on GPIO34 | mean of 50 samples about 5× per second |
| `Grove_EMG_V41/` | SH-EMG-001 | ESP32 Dev Module | Grove EMG on **GPIO34** (was GPIO35) | window statistics every 250 ms |
| `SH_ECG_ESP32_V2/` | SH-ECG-001 | ESP32 Dev Module | DFRobot SEN0213, GPIO34 via 2.2 kΩ / 10 kΩ | 100 raw samples per line at 250 Hz |
| `BioAmp_GPIO34/` | SH-EXG-001 (002) | ESP32 Dev Module | BioAmp EXG Pill, GPIO34 via 2 kΩ / 1 kΩ | ECG 500 / EEG 250 / EMG 1000 / EOG 250 Hz frames |
| `MR60BHA2_Standalone/` | SH-RESP-001 | Seeed XIAO ESP32-C6 | MR60BHA2 60 GHz radar kit | breaths/min, radar heart rate, distance once a second (USB or BLE) |

`sensor.h` holds each implementation; keep it beside the `.ino`. For a second BioAmp board, build with
`#define EXG_DEVICE_ID "SH-EXG-002"` above the include (the website's `SH-EXG-002` image does this).

## Upload from the website (recommended)

Admin and faculty accounts can upload these programs from **Firmware Upload** (`/firmware`): plug the board in by USB,
pick its sensor and port, press Upload. The images in `firmware/images/` are built from these folders by
`scripts/build_firmware.py`; see `docs/hardware/firmware-upload.md`.

## Upload with the Arduino IDE

esp32 by Espressif Systems **3.3.5**, **ESP32 Dev Module** (radar: **XIAO_ESP32C6** with *USB CDC On Boot: Enabled*),
**Partition Scheme: Huge APP (3MB No OTA)** (Wi-Fi + Bluetooth do not fit the default partition), 115200 baud.

## Wi-Fi (optional)

Every sketch includes `aiota_wifi.h` (the master copy is `common/aiota_wifi.h`; keep the copies identical). Wi-Fi stays
off until a network is stored on the board, which the website does over USB (Firmware Upload → Wi-Fi setup) with short
`WIFI:` commands. The board then serves the same JSON on TCP port 3333 and announces its IP. A `wifi_secrets.h` (copy
`wifi_secrets.example.h`, git-ignored) is used only when nothing is stored on the board.

## Safety

Bench use only: test loads and signal simulators. Never attach body electrodes while the board is connected to a
computer or charger by cable. These prototypes have no verified patient isolation and are not medical devices.
