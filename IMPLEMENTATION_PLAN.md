# Implementation plan

Status key: ✅ done in software · 🟡 partly done · ⬜ not started · 🔌 needs physical hardware to validate

| Phase | Scope | Status |
|---|---|---|
| 1 Foundation | Monorepo, FastAPI, React, auth + RBAC, migrations, design system, navigation, dashboard, simulator, WebSocket | ✅ |
| 2 Interactive anatomy | Procedural 3D body, layers, selection, isolate, exploded view, labels, hotspots, search, camera presets, live illustrative animation, GLB import path, performance modes | ✅ (licensed GLB not sourced) |
| 3 Experiments | 14 modules with theory, wiring, firmware, procedure, observations, viva, safety, compliance; compliance tracker | ✅ |
| 4 Hardware integration | ATmega2560 + ESP32 firmware, serial and MQTT acquisition, validation, device registry, calibration | ✅ software · 🔌 bench validation pending |
| 5 Analytics | Oscilloscope, filters, FFT/PSD, ECG/EEG/EMG/EOG/GSR metrics, recording, playback, compare, reports | ✅ |
| 6 Learning | Student portal, faculty dashboard, quizzes, gamification, fault lab, progress | ✅ |
| 7 AI and twin | Local FTS5 retrieval assistant with citations, optional external provider with consent and limits, 2D digital twin | ✅ (voice not implemented; 3D twin not implemented) |
| 8 Production | Pi setup, kiosk, Docker/ARM64, backup/restore, CI, docs | 🟡 written; not yet run on a Raspberry Pi |

## Next steps (in order)

1. Install on the Raspberry Pi 4 with `scripts/raspberry-pi/setup.sh`; run `scripts/benchmarking/benchmark.py`
   and record results in `docs/deployment/performance.md`.
2. Bench-validate each sensor example with the delivered SKUs (verify pinouts, I²C addresses, library APIs);
   update the compliance tracker from "pending" to measured results.
3. Validate the ESP32 gateway with the Mega over a level shifter and the authenticated Mosquitto broker.
4. Source a properly licensed anatomy GLB (or commission one) and record it in `docs/ASSET_LICENSES.md`.
5. Add Hindi and Kannada translations (`frontend/src/app/i18n.ts`) and translate experiment content.
6. Optional: ESP32 OTA with signed images; browser end-to-end tests (Playwright); voice interaction.
