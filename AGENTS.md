# Engineering conventions — AIOTA Smart Health Lab

Read this before changing the project.

## Non-negotiable constraints

1. **Educational platform, not a medical device.** No diagnosis, treatment advice or clinical claims anywhere
   (UI, reports, assistant).
2. **Never present simulated or fabricated data as a measurement.** Every message carries `mode`; the UI, the
   recorder and reports label simulated data. A recording that contains any simulated sample is stored as
   `simulation`. Unavailable values are shown as unavailable, never as zero.
3. **No false resolution claims.** Do not interpolate, pad or rescale to imply more ADC bits than the hardware
   has. Without a validated calibration profile, show ADC counts or volts.
4. **No human stimulation control.** HHI stays simulation-only. Never add code that drives stimulation hardware.
5. **Offline first.** No CDN fonts, scripts, styles or decoders. Everything needed is bundled.
6. **Authorization is server-side.** Every endpoint uses `current_user` or `require(<permission>)`. Hiding UI is
   never the only control. Return 404 (not 403) for other users' private objects.
7. **Secrets stay out of git.** `.env`, `data/`, `firmware/esp32/include/secrets.h` are ignored.

## Architecture rules

- Backend: `backend/app`. Routers in `api/`, models in `models/__init__.py`, schemas in `schemas/`. Schema
  changes need an Alembic migration in `backend/migrations/versions` (migrations run on start-up).
- Waveforms are stored as zlib-compressed float32 chunks (`WaveformChunk`), never one row per sample.
- Live data: one WebSocket per browser (`/api/v1/ws/live`), auth by first message (never a token in the URL).
  Hardware data flows ingest → `hub` (bounded queues, drop-oldest) → WebSocket.
- Device protocol is versioned (`schema_version: 1`, topic prefix `aiota/healthlab/v1`). Change
  `backend/app/acquisition/protocol.py`, `firmware/shared_protocol` and the docs together.
- Frontend: waveform samples live in ring buffers outside React state (`stores/live.ts`); charts read them per
  animation frame. Keep high-rate data out of React state.
- Raspberry Pi first: lazy-load routes, keep 3D on demand, respect `prefs.performance` and `prefs.quality`.

## Workflow

- Run `scripts/windows/test.ps1` (or the CI commands) before committing.
- Signal-processing changes need a test with a synthetic signal of known properties.
- Distinguish in `PROJECT_STATUS.md` what was tested in software from what needs physical hardware.
- Pin dependency versions (`backend/requirements.txt`, `frontend/package-lock.json`, PlatformIO platforms).
