#!/usr/bin/env bash
# Nightly mongodump for meal_app (Linux/macOS). Requires mongodump on PATH.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
RETENTION_DAYS="${MONGO_BACKUP_RETENTION_DAYS:-14}"
OUT_ROOT="${MONGO_BACKUP_DIR:-$ROOT/backups/mongo}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DEST="$OUT_ROOT/$STAMP"

# Prefer authenticated URI from env; fall back to compose defaults for local.
URI="${MONGO_URL:-mongodb://meal_app:${MONGO_APP_PASSWORD:-}@127.0.0.1:27017/meal_app?authSource=meal_app}"
DB_NAME="${DB_NAME:-meal_app}"

mkdir -p "$DEST"
echo "Dumping $DB_NAME -> $DEST"
mongodump --uri="$URI" --db="$DB_NAME" --out="$DEST"
echo "Done. Pruning dumps older than ${RETENTION_DAYS} days under $OUT_ROOT"
find "$OUT_ROOT" -mindepth 1 -maxdepth 1 -type d -mtime "+$RETENTION_DAYS" -exec rm -rf {} +
ls -la "$OUT_ROOT"
