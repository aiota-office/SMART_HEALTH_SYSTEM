# Changelog

## Unreleased — Sensors first, aligned cards

- The live connection starts in sensor mode: no simulated value is streamed or shown unless a simulation page is
  open. Simulation runs only while the Simulation Lab or Fault Lab is open and stops when you leave it; the
  Simulation/Hardware switch is gone from the measurement pages.
- Wherever a reading is missing, the page says how to acquire it with the kit (`src/app/acquire.ts`): which board
  (SH-ECG-001, SH-OXI-001, SH-TEMP-001…), how to place it, and a "How to connect" link. Channels the kit cannot
  acquire say so. Vital cards, waveforms and both twins use it; the header badge reads "SENSORS · not connected".
- Live Monitor opens on the kit's channels (ECG, EMG, GSR). Experiments are labelled "Kit sensor available" or
  "No kit sensor yet".
- Card alignment: cards in the same grid row are the same height on every page (including widget wrappers), page
  header actions are centred and do not stretch, quiz buttons line up, the Home launcher is an even grid, and the
  top bar no longer overflows on phones.

## Unreleased — 3D digital twin

- Digital Twin page opens on a 3D body (loaded on demand; performance mode starts on the 2D view). The kit's
  seven sensor points sit on the procedural teaching body with pulsing markers, leader lines and live labels
  (hardware, simulated or unavailable).
- Camera: Isometric (true orthographic) and Iso back, Front, Back, Left, Right and Top views, a perspective /
  orthographic switch, turntable, reset and full screen.
- Inspect parts: click a body part or sensor point to see what it is, which kit sensors read it and their live
  values; Focus zooms to it. Layer switches, X-ray (hide skin), isolate and exploded views.

## Unreleased — Home page, shorter sidebar, body digital twin

- New Home page (`/home`), now the first page after sign-in: a smart-healthcare hero drawn in SVG (no image
  files, works offline), the body digital twin, vital signs, board connection, getting-started steps and a
  launcher for every module.
- Sidebar: four pinned links (Home, Dashboard, Live Monitor, Digital Twin), then folding groups (Hardware Lab,
  Analysis, Learning, Management) with short labels, Help and Settings at the foot, and a Collapse button. In the
  icons-only layout a group icon opens a small menu.
- Digital Twin page has two views: Body (the kit's seven sensor points on a human figure, each showing its live
  value marked hardware or simulated, or "Unavailable" when nothing fresh arrived) and Hardware (the existing
  device topology, which no longer overflows the page).

## Unreleased — Board kit 2026-12, firmware upload from the website

- Firmware for the seven board types of the Smart Health IoT kit replaces the four older sketches in
  `firmware/esp32_boards/`: SH-TEMP-001 (MLX90614 on ESP32), SH-OXI-001 (DFRobot SEN0518), SH-GSR-001, SH-EMG-001
  (firmware 4.1, GPIO34), SH-ECG-001 (V2, 100-sample frames), SH-EXG-001/002 (BioAmp), SH-RESP-001 (MR60BHA2 radar on a
  XIAO ESP32-C6).
- Adapters: the MLX90614 adapter also reads the ESP32 `MLX90614-DCC` format (object temperature kept as `surface_c`);
  GSR accepts lines without `gpio`/`attenuation_db`; new SEN0518 (heart rate, SpO₂) and MR60BHA2 (breathing rate, radar
  heart rate, distance; kept apart from the optical heart rate) adapters. Missing values stay unavailable.
- **Firmware Upload page** (`/firmware`, admin and faculty, permission `firmware.flash`): choose the sensor and a USB
  port, upload a bundled image with esptool (pinned 5.6.0), watch progress, then connect. Only images in
  `firmware/images/manifest.json` with a matching SHA-256 can be written, only to USB ports, one at a time.
- `scripts/build_firmware.py` builds the images (PlatformIO, pioarduino 55.03.35 / Arduino-ESP32 3.3.5, Huge APP
  partitions) into `firmware/images/`.
- Wi-Fi v2 (`aiota_wifi.h`): every sketch can join Wi-Fi; the network is stored on the board over USB from the website
  (`WIFI:` commands short enough for every sketch's parser), never over Wi-Fi and never logged by the server.
- Biosignal Lab shows value tiles for the oximeter and radar boards.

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
