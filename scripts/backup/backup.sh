#!/usr/bin/env bash
# Consistent online backup of the SQLite database (safe while the server runs) plus the secret key.
#   backup.sh <data dir> <backup dir> [days to keep]
set -euo pipefail
DATA=${1:-/var/lib/aiota}; OUT=${2:-/var/backups/aiota}; KEEP=${3:-14}
STAMP=$(date +%Y%m%d-%H%M%S)
mkdir -p "$OUT"
python3 - "$DATA/aiota.db" "$OUT/aiota-$STAMP.db" <<'PY'
import sqlite3, sys
src = sqlite3.connect(sys.argv[1]); dst = sqlite3.connect(sys.argv[2])
with dst: src.backup(dst)
dst.close(); src.close()
PY
cp "$DATA/secret.key" "$OUT/secret-$STAMP.key" 2>/dev/null || true
gzip "$OUT/aiota-$STAMP.db"
chmod 600 "$OUT"/*-"$STAMP"*
find "$OUT" -name 'aiota-*.db.gz' -mtime +"$KEEP" -delete
find "$OUT" -name 'secret-*.key' -mtime +"$KEEP" -delete
echo "Backup written: $OUT/aiota-$STAMP.db.gz"
