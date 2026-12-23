# Wiring reference

All connections are made **with power off**. These tables match the firmware pin configuration; confirm the
silkscreen on your board revision first.

## Analog sensors → Arduino Mega 2560

| Sensor | VCC | GND | Signal | Firmware |
|---|---|---|---|---|
| DFRobot Gravity ECG | 5V | GND | A (analog) → A0 | `sensor_examples/dfrobot_ecg` (250 Hz) |
| BioAmp EXG Pill | 5V | GND | OUT → A0 | `bioamp_ecg/eeg/emg/eog` (250/250/500/100 Hz) |
| Grove EMG Detector | 5V | GND | SIG → A0 | `grove_emg` (500 Hz) |
| Grove GSR | 5V | GND | SIG → A1 | `grove_gsr` (10 Hz) |

## I²C sensors → Arduino Mega 2560

| Sensor | VCC | GND | SDA | SCL | Address |
|---|---|---|---|---|---|
| MLX90614-DCC (Gravity) | 5V | GND | D20 | D21 | 0x5A |
| MAX30102 (Gravity) | 5V | GND | D20 | D21 | 0x57 |

## Mega → ESP32 gateway

| Mega | ESP32 | Note |
|---|---|---|
| TX1 (D18, 5 V) | GPIO16 (RX2) | **through a 1 kΩ / 2 kΩ divider or level shifter** |
| RX1 (D19) | GPIO17 (TX2) | 3.3 V is read as HIGH by the Mega |
| GND | GND | common ground |

## MR60BHA2 kit

The radar is pre-wired to the kit's XIAO ESP32C6. Power it over USB-C and flash `sensor_examples/mr60bha2`;
its USB serial output uses the same `$AS1` frames, so it can be read directly by the server.

Per-experiment wiring diagrams are drawn in each experiment page of the app.
