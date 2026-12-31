# Project status — v0.5.0 + board kit 2026-12 (2026-12-28)

✅ implemented and tested in software · 🟡 partial · ⬜ not done · 🔌 needs physical hardware to validate

## Tests actually executed (development PC, Windows 11, Python 3.13, Node 22)

| Suite | Command | Result |
|---|---|---|
| Backend (pytest) | `pytest` in `backend/` | **147 passed** (incl. hardware tests with mock serial sources and the exact kit board lines, firmware-upload tests with a fake esptool) |
| Frontend type check | `npx tsc --noEmit` (strict) | **passed** |
| Frontend unit (Vitest) | `npx vitest run` | **23 passed** (signal utilities, anatomy sources) |
| Frontend production build | `npx vite build` | **passed** |
| Firmware compile (PlatformIO) | `pio run -d <project>` | see below |
| Browser check (built-in browser, 1280 × 800) | manual | all 21 routes render; login, live stream, recording → observations → XP, PDF report, 3D anatomy selection/exploded view verified; all 12 anatomy sources checked visually (highlight, placement markers, labels, info panel) |
| **Physical sensor (MLX90614 on Arduino Mega, COM9, 115200)** | Temperature Lab → Hardware → Connect | **tested 2026-12-15**: 2,209 lines received, 146 valid readings stored, 0 communication errors; live values, graph and history verified. Board ran the status-block firmware. Stale detection and reconnection were tested with mock sources only (cable not pulled) |
| MQTT end to end | amqtt test broker + `scripts/simulated_mqtt_device.py` | device online, telemetry and ECG waveform shown in hardware mode and labelled "simulated device" |

Backend tests cover: authentication and token revocation, role permissions (403 for students/viewers/faculty
where required), first-time setup lock, WebSocket auth rejection, simulation streaming, recording, waveform
retrieval, all four report formats, analytics (and rejection of invalid cutoffs), session privacy and review,
device registration, MQTT payload validation (bad JSON, wrong schema version, topic/device mismatch, empty
measurements, unregistered device), sequence-gap packet loss, serial frame checksum parsing, binary waveform
payloads, calibration conversion and profile restore, quiz scoring with hidden answers and one-time XP, fault
challenges, assignments and observation XP, assistant citations and medical-question refusal, simulated-device
data never stored as hardware. DSP tests use synthetic signals: deterministic generators across chunking,
heart rate recovery at 50/80/130 bpm, 80 BPM / 1 mV reference, filters, notch, Nyquist validation, frequency and
RMS, EEG band power, respiration rate, quality flags, sequence wraparound, anti-aliased resampling.

### Firmware compile results

| Project | Board | Result |
|---|---|---|
| atmega2560 (node) | Mega 2560 | ✅ RAM 522 B, flash 7.4 kB |
| dfrobot_ecg, bioamp_ecg/eeg/emg/eog, grove_emg | Mega 2560 | ✅ each RAM 279 B, flash 4.5 kB |
| grove_gsr | Mega 2560 | ✅ |
| mlx90614 | Mega 2560 | ✅ |
| max30102 | Mega 2560 | ✅ RAM 489 B, flash 7.8 kB (needed the DFRobot_RTU library, now declared) |
| esp32 (gateway) | ESP32 dev | ✅ RAM 46 kB (14 %), flash 761 kB (58 %) |
| mlx90614_json | Mega 2560 | ✅ RAM 514 B, flash 8.1 kB (not yet flashed to the board) |
| mr60bha2 (old Mega/C6 example) | XIAO ESP32C6 | ⬜ superseded by the kit's MR60BHA2_Standalone sketch below |
| **Website images** (`scripts/build_firmware.py`, PlatformIO 6.2.0, pioarduino 55.03.35 = Arduino-ESP32 3.3.5, huge_app, Wi-Fi v2 helper) | see below | ✅ all 8 compiled 2026-12-28; merged images checked: bootloader at 0x1000 (C6: 0x0), partition table at 0x8000, app at 0x10000 |
| ↳ SH-TEMP-001, SH-OXI-001 | ESP32 dev | ✅ app 1.70 MB of 3.1 MB (54 %), RAM 20 % |
| ↳ SH-GSR-001, SH-EMG-001, SH-ECG-001 | ESP32 dev | ✅ app 1.68–1.69 MB (54 %), RAM 20 % |
| ↳ SH-EXG-001, SH-EXG-002 (same sketch, device id set at build time) | ESP32 dev | ✅ app 1.68 MB (54 %); each image contains only its own id |
| ↳ SH-RESP-001 | XIAO ESP32-C6 | ✅ app 1.39 MB (44 %), RAM 16 % (failed on core 4.0, which removed `BLEDevice.h`) |

Only the user's own MLX90614 firmware and the earlier GSR board sketch (USB and Bluetooth) have run on a physical board so far. The website images are compile-checked only: none has been flashed to a board yet.

## Feature checklist

| Area | Status | Notes |
|---|---|---|
| Auth, RBAC (6 roles), audit, rate limit | ✅ | Argon2, revocable JWT, server-side permission checks |
| Database + migrations + seed | ✅ | 32 tables, Alembic `0001`, SQLite WAL; PostgreSQL configurable but untested |
| Simulation (13 signals, artifacts, faults, seed) | ✅ | 80 BPM / 1 mV reference. Opt-in only: runs while the Simulation Lab or Fault Lab is open; the app starts in sensor mode and shows how to acquire each missing reading (tested in software, 2026-12-31) |
| Dashboard (vitals, waves, status, latency, stale data, clock offset, widgets) | ✅ | |
| Live monitor, oscilloscope (trigger, cursors, measurements, PNG/CSV, raw vs filtered) | ✅ | |
| Signal analytics (filters, FFT, PSD, ECG/EEG/EMG/EOG/GSR/respiration) | ✅ | |
| 3D anatomy (layers, selection, isolate, exploded, labels, search, views, live animation, quality) | ✅ | procedural, labelled simplified |
| Anatomy **Sources** (ECG, EEG, EMG, EOG, PPG, RESP, PCG, GSR, NIBP, BIOZ, TEMP, DUST) | ✅ | highlights the body parts used, 3D sensor placement (electrodes, leads, cuff, clip, radar, IR, microphone, particles), info panel with live waveform; `?source=` links from Live Monitor and Oscilloscope |
| Licensed anatomy GLB | ⬜ | import path implemented, no model sourced |
| 14 experiments (all 24 sections), firmware copy/download | ✅ | content to be reviewed by faculty |
| Compliance tracker | ✅ | 19 items |
| MLX90614 USB serial integration (adapter registry, reconnect, stale detection, history, Temperature Lab) | ✅ | **tested with the physical sensor** |
| Grove GSR ESP32 board over USB | ✅ | **tested with the physical board** (COM3): identification, READ, Start/Stop, 81 readings, 0 errors |
| ESP32 ECG, EMG and BioAmp EXG boards | ✅ 🔌 | tested with exact firmware lines and a mock board; physical boards not yet tested |
| Bluetooth (outgoing/incoming port labelling) and Wi-Fi (TCP) links | ✅ ✅ (Bluetooth) | **Bluetooth tested on 2026-12-24 with the physical SH-GSR-001 board on COM19**: connect, START, 14+ readings, 0 errors, waveform drawn. The GSR sensor read ADC 0 (input at 0 V, "low limit") during that test, so only the link was verified, not the sensor signal. Unreachable board (SH-EXG-001 off, COM16) gives a clear error after one retry. Wi-Fi tested only with a local TCP stand-in board |
| Board kit 2026-12 (SH-TEMP-001 MLX90614, SH-OXI-001 SEN0518, SH-GSR-001, SH-EMG-001 Grove v4.1, SH-ECG-001 V2, SH-EXG-001/002 BioAmp, SH-RESP-001 MR60BHA2 radar) | ✅ 🔌 | adapters tested with the exact firmware lines from the kit sketches and a mock board; SEN0518 and radar values are labelled module-reported (unvalidated). New kit sketches not yet run on a physical board through the website |
| Firmware upload from the website (`/firmware`, admin + faculty) | ✅ 🔌 | esptool 5.6.0 driven by the backend, image checksums verified, port released before flashing, Wi-Fi credentials set over USB and stored only on the board; tested with a fake esptool and mock serial only. **No board has been flashed from the website yet** |
| MAX30102 | 🔌 | adapter registered as planned; readings rejected until implemented |
| Device management, serial + MQTT acquisition | ✅ 🔌 | MQTT with real ESP32 untested |
| Calibration center | ✅ 🔌 | no sensor calibrated yet |
| Recording, playback, compare, delete, storage | ✅ | |
| Reports PDF/CSV/Excel/JSON | ✅ | |
| Student portal, faculty, admin, quizzes, gamification, certificate | ✅ | |
| Fault lab (explore + challenges) | ✅ | |
| AI assistant (FTS5, citations, consent, limits, refusal) | ✅ | external provider path untested (no key) |
| Digital twin (2D, from registry and telemetry) | ✅ | 3D twin not built |
| Voice interaction | ⬜ | |
| OTA updates | ⬜ | documented as future work |
| i18n | 🟡 | English complete; Hindi/Kannada registered, untranslated |
| Offline/PWA | 🟡 | local assets + service worker; not tested offline on HTTPS |
| Docker, Nginx, Mosquitto ACL, systemd, kiosk, backup/restore, CI | 🟡 | written; Docker not installed on dev PC, Pi scripts not run |
| Raspberry Pi performance | ⬜ 🔌 | targets in `docs/deployment/performance.md` |

## Known issues

- Anatomy labels no longer use drei `<Html>` (its nested React roots dropped labels under React 19); they are a projected HTML overlay.
- The 3D scene takes several seconds to appear under software WebGL (a loading overlay is shown).
- The main JS chunk is 522 kB (172 kB gzip); route-level splitting already applied.
- `scripts/benchmarking/benchmark.py` uses the Unix `resource` module (runs on the Pi, not on Windows).
- The development `.env` has demo mode enabled; never copy it to a deployment.

## Hardware-dependent validation still required

Each sensor example on the delivered SKU; MAX30102 board type and library API; MR60BHA2 library API; ESP32
gateway with level shifting; Mosquitto authentication with real devices; touchscreen resolution and touch;
kiosk boot; Pi performance and thermal behaviour; electrical isolation review before any human use.
