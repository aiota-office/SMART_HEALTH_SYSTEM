# Changelog

## Unreleased — Light navy design

- Light design is now the default: white cards on a light-neutral page, navy primary, teal and green accents.
  Existing users are moved to it once; Settings → Theme still offers Dark.
- Design tokens (`frontend/src/index.css`) cover surfaces, text, accents, status, simulation (violet), hover,
  code blocks, card shadow and the 3D viewport. Components use tokens only, no raw colours.
- Removed the background glow gradients and glass blur; cards use a subtle shadow. Plain borders use the theme
  hairline (Tailwind 4 defaults them to the text colour).
- Signal traces take theme colours per channel (`--ch-*`, `charts/colors.ts`), with darker hues that stay
  readable on white.
- 3D anatomy viewer is a flat navy viewport (no gradient); source colours around it follow the theme.
- "Start recording" is a navy button with a red record dot instead of a large red button.

## 0.5.0 — 2026-12-24 — Clear port choice, Bluetooth incoming/outgoing, Wi-Fi

- Connection card with USB, Bluetooth and Wi-Fi tabs.
- Ports are classified from their Windows hardware IDs:
  - USB serial chip;
  - Bluetooth **outgoing**, with the board's paired name (for example "COM16 → SH-EXG-001");
  - Bluetooth **incoming**, listed as unused.
- Wi-Fi link:
  - the backend connects to `tcp://host:3333` through pyserial's socket transport, with reconnect, an optional
    `AUTH` token and the address that boards announce;
  - the four board sketches gain an optional Wi-Fi server (`aiota_wifi.h`, enabled by `wifi_secrets.h`).
- Header shows HARDWARE · USB / BLUETOOTH / WI-FI.
- Tested with the physical Grove GSR board over USB: 81 readings, 0 errors.

## 0.4.0 — 2026-12-24 — ESP32 biosignal boards

- Adapters for the SMART HEALTH IoT ESP32 boards. Each line is validated against the firmware's exact JSON format:
  - DFRobot SEN0213 ECG (SH-ECG-001);
  - Grove EMG (SH-EMG-001);
  - Grove GSR (SH-GSR-001);
  - BioAmp EXG Pill (SH-EXG-001), in ECG, EEG, EMG and EOG modes.
- Serial manager:
  - board identification by `sensor` or `device_id`;
  - board messages (boot/status/ack) logged without counting as errors, and streaming state tracked;
  - whitelisted command sending (START/STOP/mode), with STOP sent on disconnect;
  - link type (USB, Bluetooth or mock) shown in the header;
  - a 2 s write timeout for unreachable Bluetooth boards.
- New Biosignal Lab page (`/lab/biosignals`): board control, live raw-ADC waveforms, board-reported values, raw
  serial viewer, recording, and a safety warning when connected by USB cable.
- `EMG_RMS` hardware-only live channel. Waveform boards store history at most once per second.
- Development mock `MOCK-EXG` board. The board firmware and plot scripts are copied to `firmware/esp32_boards/`.

## 0.3.0 — 2026-12-15 — Physical sensor integration, phase 1

- Real MLX90614 integration over USB serial, tested with the physical sensor: port discovery, manual port and
  baud selection, connect/disconnect, automatic reconnection, stale-data detection, server timestamps.
- Sensor adapter registry (`backend/app/acquisition/adapters.py`): MLX90614 implemented; MAX30102, Grove GSR,
  DFRobot ECG, Grove EMG, BioAmp EXG and MR60BHA2 registered as planned.
- Accepts newline JSON, the board's human-readable status blocks and AIOTA frames; other text is logged.
- Reading history in SQLite (`sensor_readings`, migration 0002) with API, CSV export and retention.
- MQTT `…/reading` topic shares the same adapters (for ESP32 gateways and the Windows serial bridge).
- Temperature Lab page: connection panel, 12 measurement cards, real-time and historical graphs, raw serial
  viewer, recording, observation table, reports, full screen. Anatomy TEMP hotspot opens it.
- Header shows the transport (HARDWARE · USB / MOCK USB / no source). Disconnects never fall back to simulation.
- `scripts/windows/serial_bridge.py`, `firmware/sensor_examples/mlx90614_json`, development MOCK serial port.

## 0.2.0 — 2026-12-14

- Anatomy: new **Sources** selector for all 12 measurement sources. Selecting one highlights the body parts it
  measures (pulsing glow, other parts faded), draws the sensor placement in 3D (electrodes with lead wires to the
  front end, BP cuff, finger clip, radar with waves, IR thermometer, chest microphone, particle cloud), frames the
  camera, and opens an info panel (what it measures, physiology, placement steps, hardware status, signal range,
  live waveform, experiment and oscilloscope links). Deep link `/anatomy?source=ECG`; "Show on 3D body" links
  from Live Monitor and Oscilloscope.
- Anatomy: rebuilt procedural body with lathed torso and head, tapered limbs, hands and feet, ribs, folded brain
  hemispheres with cerebellum and brainstem, shaped heart with great vessels, lobed lungs, arteries, veins and
  nerves. Still labelled as a simplified educational model.
- Anatomy: labels moved to a projected HTML overlay (fixes a missing-label bug); imported GLB models get the same
  source highlighting.

## 0.1.0 — 2026-12-14

First working simulation-first release.

- FastAPI backend: authentication (Argon2, revocable bearer tokens), six roles with server-side permissions,
  SQLite WAL with Alembic migrations, audit log, rate limiting.
- Deterministic seeded simulator for 13 signal types, with artifacts and fault injection.
- Live WebSocket streaming per client with backpressure; serial and MQTT hardware acquisition with schema
  validation and registered-device enforcement.
- Chunked compressed waveform recording, playback, comparison; PDF/CSV/Excel/JSON reports labelled by mode.
- SciPy signal processing: Butterworth filters, notch, FFT, Welch PSD, R-peaks, HRV, EEG bands, EMG envelope,
  EOG events, GSR metrics, quality estimation.
- React app: 24 pages, kiosk layout, dark/light themes, reduced motion, low-power mode, offline service worker.
- Interactive procedural 3D anatomy with organ-to-experiment mapping and illustrative live animation.
- 14 experiment modules, compliance tracker, calibration center, device management, 2D digital twin.
- Learning portal, faculty and admin dashboards, quizzes, badges, fault diagnosis challenges.
- Local knowledge assistant with citations and optional external AI provider (consent, limits, timeouts).
- Firmware: ATmega2560 node, ESP32 MQTT gateway, 10 sensor example projects, shared serial protocol.
- Docker (ARM64), Nginx, authenticated Mosquitto, systemd, kiosk, backup/restore, CI, documentation.
