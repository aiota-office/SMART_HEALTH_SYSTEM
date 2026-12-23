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

## In progress — realistic BodyParts3D model (user-approved 2026-12-14)

The user chose BodyParts3D (CC BY 4.0, DBCLS) and wants the body to "appear clearly". Approved download:
`partof_BP3D_4.0_obj_99.zip` (62 MB), `partof_parts_list_e.txt`, `partof_element_parts.txt`, `coordinate_system.png`
from https://dbarchive.biosciencedbc.jp/data/bodyparts3d/LATEST/ into the session scratch folder (not the repo).
`partof_element_parts.txt` maps compound organs (skin FMA7163, heart FMA7088, brain FMA50801, cerebellum FMA67944,
brainstem FMA79876, spinal cord FMA7647, trachea FMA7394, aorta FMA3734, skeletal system FMA23881, lungs, eyeballs,
muscles…) to element meshes `FJxxxx.obj` (column 3).

Remaining steps:
1. Unzip; confirm units/axes from `coordinate_system.png` and the OBJ bounds (likely millimetres, z up).
2. Python (trimesh + fast-simplification): merge the elements of each organ group, decimate, scale to metres, y up,
   centre to match `ProceduralBody` (feet ≈ −0.97 m, crown ≈ 0.88 m, facing +z, person's left = +x), name nodes with
   the organ prefixes in `frontend/public/models/README.md` (heart, brain, eyes, lungs, muscles, skin, circulatory,
   respiratory, nervous, skeletal), export one GLB ≤ ~15 MB to `frontend/public/models/anatomy.glb`.
3. For clarity: skin semi-transparent but clearly visible, distinct organ colours, good lighting; make the GLB the
   default when present (toggle already exists), keep source markers/labels working on it.
4. Add the attribution "BodyParts3D, © The Database Center for Life Science licensed under CC Attribution 4.0
   International" in the app (anatomy page) and `docs/ASSET_LICENSES.md`; test in browser; commit.
