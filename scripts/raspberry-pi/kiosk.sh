#!/usr/bin/env bash
# Waits for the local server, then opens Chromium full-screen. Restarted by systemd if closed.
set -u
URL="${AIOTA_KIOSK_URL:-http://localhost}"
for _ in $(seq 1 90); do
  curl -fsS "$URL/api/v1/health" >/dev/null 2>&1 && break
  sleep 2
done
BROWSER=$(command -v chromium-browser || command -v chromium)
exec "$BROWSER" --kiosk --noerrdialogs --disable-infobars --no-first-run --disable-translate \
  --disable-features=TranslateUI --overscroll-history-navigation=0 --check-for-update-interval=31536000 \
  --password-store=basic --touch-events=enabled "$URL/login"
