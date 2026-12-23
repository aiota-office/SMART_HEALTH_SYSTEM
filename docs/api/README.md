# API

Interactive documentation: `http://<server>/api/docs`. The full OpenAPI document is exported to
[openapi.json](openapi.json) (57 paths in this release).

All endpoints are under `/api/v1` and, except `/auth/login`, `/auth/status`, `/auth/setup` and `/health`, need
`Authorization: Bearer <token>`. Errors are JSON `{"detail": "..."}` (validation errors: a list of field
problems). List endpoints accept `limit` and `offset`.

| Area | Main endpoints |
|---|---|
| Auth | `POST /auth/login`, `GET /auth/me`, `POST /auth/logout` (revokes all tokens), `POST /auth/password`, `PUT /auth/consent` |
| Users | `GET/POST /users`, `PATCH /users/{id}` |
| Devices | `GET/POST /devices`, `PUT/DELETE /devices/{id}`, `GET /devices/{id}/events`, `GET /sensors`, `PUT /sensors/{id}/device/{device}` |
| Acquisition | `GET /system/acquisition`, `GET /system/serial/ports`, `POST /system/serial/start|stop` |
| Experiments | `GET /experiments`, `GET /experiments/{code}` |
| Sessions | `GET /sessions`, `GET/PATCH/DELETE /sessions/{id}`, `POST /sessions/{id}/review`, `GET /sessions/storage`, `GET /waveforms/{id}/{channel}` |
| Analytics | `POST /analytics/analyze`, `POST /analytics/sessions/{id}` |
| Reports | `GET /reports/{id}.pdf|csv|xlsx|json` |
| Calibration | `GET/POST /calibration`, `POST /calibration/{id}/activate`, `GET /calibration/{id}/convert?adc=` |
| Learning | `/learning/structure`, `/learning/assignments`, `/learning/progress`, `/quizzes`, `/achievements`, `/faults` |
| Assistant | `GET /assistant/status`, `POST /assistant/ask`, `GET/POST /assistant/documents` |
| System | `/dashboard`, `/system/health`, `/system/audit`, `/compliance`, `/settings` |

## Live WebSocket `/api/v1/ws/live`

First message: `{"action":"auth","token":"..."}` (closed with code 4401 if invalid). Then:

| Client → server | Effect |
|---|---|
| `subscribe {channels:[...]}` | channels to stream (max 6) |
| `mode {mode:"simulation"|"hardware"}` | switch source; stops any recording |
| `params {params:{...}}`, `restart` | simulator settings |
| `fault {code}`, `challenge {id}` | inject a fault / start a hidden challenge |
| `pause {paused}` | stop sending to this client |
| `record_start {name, experiment}`, `record_pause`, `record_resume`, `record_stop` | recording |
| `ping {t}` | replies `pong` for latency |

Server messages: `ready`, `waveform {channel, fs, unit, samples, seq, mode}`, `scalars {values, mode}`, `mode`,
`params`, `recording`, `fault`, `notice`, `error`, `device_event`, `pong`.

## Device protocol

MQTT topics `aiota/healthlab/v1/devices/{device_id}/{telemetry|waveform|status|events|config}`; payload schemas
in `backend/app/acquisition/protocol.py`. Serial frames: `firmware/shared_protocol/README.md`.
