#!/usr/bin/env bash
# Restore a backup. Stops the backend, keeps the current database aside, restores, restarts.
#   sudo restore.sh /var/backups/aiota/aiota-YYYYmmdd-HHMMSS.db.gz [data dir]
set -euo pipefail
FILE=$1; DATA=${2:-/var/lib/aiota}
[[ -f "$FILE" ]] || { echo "No such backup: $FILE"; exit 1; }
gzip -t "$FILE"
systemctl stop aiota-backend 2>/dev/null || docker compose stop backend 2>/dev/null || true
mv "$DATA/aiota.db" "$DATA/aiota.db.before-restore-$(date +%s)" 2>/dev/null || true
rm -f "$DATA/aiota.db-wal" "$DATA/aiota.db-shm"
gunzip -c "$FILE" > "$DATA/aiota.db"
KEY="${FILE/aiota-/secret-}"; KEY="${KEY%.db.gz}.key"
[[ -f "$KEY" ]] && cp "$KEY" "$DATA/secret.key"
chown aiota:aiota "$DATA"/aiota.db "$DATA"/secret.key 2>/dev/null || true
sqlite3 "$DATA/aiota.db" "PRAGMA integrity_check;" | grep -q '^ok$' && echo "Integrity check passed"
systemctl start aiota-backend 2>/dev/null || docker compose start backend 2>/dev/null || true
echo "Restored from $FILE"
