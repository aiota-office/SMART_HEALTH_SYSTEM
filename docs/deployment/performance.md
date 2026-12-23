# Performance profile (Raspberry Pi 4, 4 GB)

**These are targets. None has been measured on a Raspberry Pi yet.**

| Item | Target | How the design supports it |
|---|---|---|
| Touchscreen | 1280 × 800, usable without hover | kiosk layout, 44 px touch targets, compact sidebar |
| Waveforms | smooth at 15–30 fps for 4 channels | ring buffers outside React, min/max decimation, low-power mode caps 15 fps |
| Memory | backend < 300 MB, browser < 800 MB | bounded buffers (30 s per channel), bounded WebSocket queues, Docker limit 900 MB |
| 3D anatomy | interactive at low quality | on-demand route, demand frameloop when idle, dpr 1, no antialias on low |
| Storage | ~1 kB/s per 250 Hz channel | float32 + zlib chunks; `AIOTA_MAX_STORAGE_MB` limit |
| Recovery | reconnect after network loss | WebSocket backoff (≤ 32 s), MQTT auto-reconnect, ESP32 nonblocking reconnect |

## Test procedure

1. Kiosk on the touchscreen open on the Dashboard, plus `benchmark.py --clients 5 --seconds 300` from a laptop.
2. Record `top` (CPU, RSS of uvicorn and chromium), `vcgencmd measure_temp`, and benchmark output.
3. Repeat with the Anatomy page open in the kiosk.
4. Leave a 2-hour recording running; check that memory stays flat.

## Measured results

| Date | Scenario | CPU | Backend RSS | Browser RSS | Gap p99 | Notes |
|---|---|---|---|---|---|---|
| — | not yet run | | | | | |

Reference from the development PC (Windows, not representative): the production frontend build has a 521 kB
main chunk (172 kB gzip) and a lazily loaded 1.04 MB anatomy chunk (280 kB gzip).
