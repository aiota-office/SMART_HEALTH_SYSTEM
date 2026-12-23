# Architecture

```
Sensors ─► ATmega2560 ─UART─► ESP32 ─Wi-Fi/MQTT─► Mosquitto ─► FastAPI ─► validation + DSP ─► SQLite (WAL)
                    └──USB serial────────────────────────────────►   │                         │
                                                                     └──► WebSocket ─► React (kiosk / LAN)
```

## Backend (`backend/app`)

| Module | Responsibility |
|---|---|
| `core/` | settings (`AIOTA_*` env), database engine (SQLite WAL, foreign keys), security (Argon2, JWT with per-user `token_version` for revocation, permissions, rate limiting, audit) |
| `models/` | 32 tables: institutions, users, roles, permissions, courses, batches, devices, sensors, sessions, waveform chunks, calibration, quizzes, progress, reports, knowledge, audit, settings |
| `acquisition/` | `protocol.py` (versioned MQTT JSON + checksummed serial frames), `ingest.py` (registry checks, sequence-gap loss counting), `serial_service.py`, `hub.py` (bounded fan-out) |
| `mqtt/` | paho-mqtt subscriber with automatic reconnection |
| `simulation/` | index-addressed deterministic generators (same seed ⇒ same samples regardless of chunking) |
| `services/` | per-client simulation stream with faults, chunked recorder, gamification |
| `signal_processing/` | SciPy DSP; every cutoff is validated against the real sampling rate |
| `reports/` | ReportLab PDF with plotted waveforms, CSV, Excel, JSON |
| `ai/` | SQLite FTS5 retrieval, optional OpenAI-compatible provider, medical-question guard |
| `content/` | experiment library, hardware inventory, compliance tracker, fault library |

## Frontend (`frontend/src`)

- `stores/live.ts` — single WebSocket, reconnect with backoff, ping latency, channel subscription by reference
  count, ring buffers outside React state.
- `charts/` — uPlot live waveforms (15/30 fps, min/max decimation), static plots, ECharts bar chart (lazy).
- `anatomy/` — React Three Fiber scene, demand rendering when idle, quality presets, optional GLB.
- `pages/` — one lazy-loaded route per feature.

## Operating modes

| Mode | Source | Label in UI |
|---|---|---|
| Simulation | per-browser server generator | SIMULATION (violet) |
| Direct USB serial | `$AW1/$AS1/$AE1` frames from a Mega | HARDWARE |
| MQTT wireless | ESP32 gateways | HARDWARE |
| Playback | stored chunks | the session's recorded mode |
| Fault simulation | simulator with fault overrides | SIMULATION + fault badge |

A device that reports `mode: simulation` (for example `scripts/simulated_mqtt_device.py`) is labelled
"simulated device" even in hardware mode, and recordings containing it are stored as simulation.

## Architecture decisions

1. **Simulation runs on the server, one stream per WebSocket.** Students do not affect each other, and the
   same DSP/recording path is exercised as for hardware.
2. **Bearer tokens in `Authorization`, not cookies.** No CSRF exposure; WebSocket authenticates with its first
   message so tokens never appear in URLs or logs.
3. **SQLite WAL + compressed float32 chunks** (5 s per row). Roughly 1 kB/s per 250 Hz channel; PostgreSQL is
   supported through `AIOTA_DATABASE_URL`.
4. **Capability-based devices.** Sensors are mapped to any device; nothing assumes a fixed controller layout.
5. **No full anatomy GLB shipped.** No suitably licensed model could be verified offline, so the app draws an
   original, explicitly simplified procedural body and offers a documented GLB import path.
6. **shadcn/ui pattern without Radix.** Components follow the shadcn approach (copy-in, `cva`, `tailwind-merge`)
   but avoid Radix to keep the Pi bundle small.
7. **TypeScript 5.9** rather than 7.x, for stable tooling compatibility.
8. **2D digital twin only.** It is drawn from the registry and telemetry; a 3D twin was judged not worth the
   Raspberry Pi cost.
