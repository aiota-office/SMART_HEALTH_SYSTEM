# Tests

- Backend unit, API, WebSocket and integration tests: `backend/tests` (pytest). They exercise the full stack
  in-process: migrations, auth, live streaming, recording, reports, MQTT payload ingestion and serial frames.
- Frontend unit tests: `frontend/src/**/*.test.ts` (Vitest).
- Firmware: compile checks with PlatformIO (`.github/workflows/ci.yml`).
- `integration/` and `e2e/` are reserved for hardware-in-the-loop and browser (Playwright) tests, not yet written.
