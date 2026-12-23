# Hardware integration

**Status:** the MLX90614 is integrated and tested over USB, see [mlx90614-usb.md](mlx90614-usb.md). Other sensors are not yet validated. Verify every SKU,
board revision, pinout and library API on the bench before connecting a person.

## Inventory

| Item | SKU | Qty | Interface used | Notes |
|---|---|---:|---|---|
| DFRobot Gravity Analog ECG | 1356234 | 1 | analog → Mega A0 | no on-board ADC; 10-bit via Mega |
| DFRobot Gravity MAX30102 | 1254410 | 1 | I²C (0x57) | confirm it is the SEN0344-type board with its own MCU; MAX30102 ADC is 18-bit |
| Seeed Grove GSR | 765925 | 1 | analog → A1 | resistance formula needs your no-finger calibration value |
| DFRobot Gravity MLX90614-DCC | 1074720 | 1 | I²C (0x5A) | surface temperature |
| BioAmp EXG Pill | R110655 | 2 | analog → A0 | single channel each; ECG/EEG/EMG/EOG by electrode placement |
| Waveshare 10.1" HDMI LCD (B) | 938877 | 1 | HDMI + USB touch | 1280 × 800 |
| Raspberry Pi 4 Model B 4 GB | 471149 | 1 | server | Raspberry Pi OS 64-bit |
| Arduino Mega 2560 | 14135 | 14 | sensor nodes | 5 V logic, no SWD |
| ESP32-WROOM-32 38-pin | 1165429 | 12 | Wi-Fi gateways | 3.3 V logic |
| Seeed MR60BHA2 kit | R195939 | 1 | UART on kit's XIAO ESP32C6 | radar, not electrode based |
| Seeed Grove EMG Detector | 1135209 | 1 | analog → A0 | |

## Bring-up order

1. One Mega + one sensor over USB: flash the sensor example, open IoT Devices → Direct USB serial, register
   `node-001`, choose the port, switch the header to **Hardware**.
2. Add an ESP32 gateway: Mega `Serial1` → level shifter → ESP32 GPIO16; set `UPLINK Serial1` in
   `firmware/atmega2560/src/config.h`; fill `firmware/esp32/include/secrets.h`; add a Mosquitto user per device.
3. Scale out: register more devices; map sensors to devices on the Devices page.

## Logic levels and power

- **Never connect a 5 V output to an ESP32 pin.** Use a 1 kΩ/2 kΩ divider or a bidirectional level shifter on
  Mega TX → ESP32 RX. ESP32 TX (3.3 V) is read correctly by the Mega.
- Common ground between every board in a link.
- Electrode front ends must be powered from isolated supplies when connected to a person; see
  [safety](../safety/README.md).

## Bandwidth

| Link | Capacity | Suitable for |
|---|---|---|
| 9600 bps Bluetooth UART | ~960 B/s | scalars, ≤ ~50 Hz single-channel waveform |
| 115200 bps USB/UART | ~11 kB/s | 250–500 Hz single channel (frames are ASCII) |
| Wi-Fi/MQTT | network limited | multiple channels; use `samples_b64` int16 payloads for high rates |

24-bit 8 kSPS raw data (24 kB/s before framing) cannot pass through 9600 bps.

## Known limitations against the client specification

See the Compliance page (source: `backend/app/content/hardware.py`). In summary: no 24-bit ECG ADC, 18-bit (not
22-bit) SpO₂ ADC, radar instead of electrode respiration, no NIBP or bio-impedance hardware, no external 4-channel
ADC, no Bluetooth module, ATmega2560 has no SWD, each BioAmp EXG Pill is single channel.

## Firmware build results (this release)

See `PROJECT_STATUS.md`. Compile with PlatformIO: `pio run -d firmware/<project>`.
