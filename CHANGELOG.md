# Changelog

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
