#!/usr/bin/env bash
set -euo pipefail

ENV_FILE="${BACKUP_ENV_FILE:-/etc/indihub/backup.env}"
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
fi

PROJECT_DIR="${PROJECT_DIR:-/var/www/indihub}"
BACKUP_ROOT="${BACKUP_ROOT:-/var/backups/indihub}"
DAILY_DIR="$BACKUP_ROOT/daily"
TEXTFILE_DIR="${TEXTFILE_DIR:-$PROJECT_DIR/shared/monitoring/textfile}"
PROM_FILE="$TEXTFILE_DIR/indihub_backup.prom"
LOCK_FILE="${LOCK_FILE:-/run/indihub-backup.lock}"
LOCAL_KEEP_COUNT="${LOCAL_KEEP_COUNT:-2}"

mkdir -p "$DAILY_DIR" "$TEXTFILE_DIR"
chmod 700 "$BACKUP_ROOT" "$DAILY_DIR"
chmod 755 "$TEXTFILE_DIR"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another indihub-backup instance is already running." >&2
  exit 1
fi

START_TS="$(date +%s)"
RUN_STAMP="$(date -u +%Y-%m-%d_%H%M%SZ)"
STAGE_DIR="$DAILY_DIR/$RUN_STAMP"
mkdir -p "$STAGE_DIR/postgres" "$STAGE_DIR/grafana" "$STAGE_DIR/portainer" "$STAGE_DIR/secrets"
chmod 700 "$STAGE_DIR"

PREV_SUCCESS_TS=0
if [[ -f "$PROM_FILE" ]]; then
  PREV_SUCCESS_TS="$(awk '/^indihub_backup_last_success_timestamp /{print $2}' "$PROM_FILE" 2>/dev/null || echo 0)"
fi
[[ "$PREV_SUCCESS_TS" =~ ^[0-9]+$ ]] || PREV_SUCCESS_TS=0

BACKUP_STATUS=0
R2_CONFIGURED=0
R2_SNAPSHOT_COUNT=0
LOCAL_BYTES=0

write_metrics() {
  local end_ts duration success_ts tmp_prom
  end_ts="$(date +%s)"
  duration=$((end_ts - START_TS))
  success_ts="$PREV_SUCCESS_TS"
  if [[ "$BACKUP_STATUS" -eq 1 ]]; then
    success_ts="$end_ts"
  fi
  tmp_prom="${PROM_FILE}.tmp.$$"
  cat > "$tmp_prom" <<EOF
# HELP indihub_backup_last_status 1 if last backup run succeeded, 0 if failed
# TYPE indihub_backup_last_status gauge
indihub_backup_last_status $BACKUP_STATUS
# HELP indihub_backup_last_attempt_timestamp Unix timestamp of last backup attempt
# TYPE indihub_backup_last_attempt_timestamp gauge
indihub_backup_last_attempt_timestamp $end_ts
# HELP indihub_backup_last_success_timestamp Unix timestamp of last successful backup
# TYPE indihub_backup_last_success_timestamp gauge
indihub_backup_last_success_timestamp $success_ts
# HELP indihub_backup_duration_seconds Duration of last backup run in seconds
# TYPE indihub_backup_duration_seconds gauge
indihub_backup_duration_seconds $duration
# HELP indihub_backup_local_bytes Size in bytes of the latest local daily backup staging directory
# TYPE indihub_backup_local_bytes gauge
indihub_backup_local_bytes $LOCAL_BYTES
# HELP indihub_backup_r2_configured 1 when Cloudflare R2 credentials and restic repo are configured
# TYPE indihub_backup_r2_configured gauge
indihub_backup_r2_configured $R2_CONFIGURED
# HELP indihub_backup_r2_snapshot_count Number of snapshots retained in R2 restic repository
# TYPE indihub_backup_r2_snapshot_count gauge
indihub_backup_r2_snapshot_count $R2_SNAPSHOT_COUNT
EOF
  chmod 644 "$tmp_prom"
  mv -f "$tmp_prom" "$PROM_FILE"
}
trap write_metrics EXIT

echo "[$(date -Is)] Starting 1HandIndia backup -> $STAGE_DIR"

# 1. PostgreSQL cluster roles + individual custom-format DB dumps (direct PG port 5432, bypassing pgbouncer)
sudo -u postgres pg_dumpall --globals-only -p 5432 > "$STAGE_DIR/postgres/globals.sql"
for db in indihub indihub_staging; do
  if sudo -u postgres psql -p 5432 -tAc "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1; then
    sudo -u postgres pg_dump -p 5432 -Fc --no-owner --no-acl "$db" > "$STAGE_DIR/postgres/${db}.dump"
  fi
done
(
  cd "$STAGE_DIR/postgres"
  shopt -s nullglob
  files=(globals.sql *.dump)
  ((${#files[@]})) && sha256sum "${files[@]}" > SHA256SUMS
)

# 2. Hot SQLite backup of Grafana state DB (crash-consistent without stopping container)
if [[ -f "$PROJECT_DIR/shared/monitoring/grafana-data/grafana.db" ]]; then
  python3 - "$PROJECT_DIR/shared/monitoring/grafana-data/grafana.db" "$STAGE_DIR/grafana/grafana.db" <<'PY'
import sqlite3, sys
src = sqlite3.connect(f"file:{sys.argv[1]}?mode=ro", uri=True)
dst = sqlite3.connect(sys.argv[2])
with dst:
    src.backup(dst)
src.close()
dst.close()
PY
fi

# 3. Portainer data snapshot
if [[ -d /var/lib/docker/volumes/portainer_data/_data ]]; then
  cp -a /var/lib/docker/volumes/portainer_data/_data/. "$STAGE_DIR/portainer/"
fi

# 4. Trigger Redis BGSAVE cleanly if running
if docker ps --format '{{.Names}}' | grep -qx 'indihub-redis' && [[ -f "$PROJECT_DIR/.env.production" ]]; then
  REDIS_PW="$(python3 -c '
import pathlib
for line in pathlib.Path("/var/www/indihub/.env.production").read_text().splitlines():
    if line.startswith("REDIS_PASSWORD="):
        v = line.split("=", 1)[1].strip().strip("\"\x27")
        print(v)
        break
' 2>/dev/null || true)"
  if [[ -n "$REDIS_PW" ]]; then
    printf 'AUTH %s\nBGSAVE\n' "$REDIS_PW" | docker exec -i indihub-redis redis-cli --no-auth-warning >/dev/null 2>&1 || true
    sleep 2
  fi
fi

# 5. Collect app & mobile secrets/env paths safely into staging
shopt -s nullglob
for f in "$PROJECT_DIR"/.env* "$PROJECT_DIR"/apps/*.json "$PROJECT_DIR"/apps/*/*.jks "$PROJECT_DIR"/apps/*/*.keystore; do
  [[ -f "$f" ]] && cp -a "$f" "$STAGE_DIR/secrets/"
done
shopt -u nullglob
if [[ -f "$PROJECT_DIR/shared/monitoring/.env.monitoring" ]]; then
  cp -a "$PROJECT_DIR/shared/monitoring/.env.monitoring" "$STAGE_DIR/secrets/"
fi

LOCAL_BYTES="$(du -sb "$STAGE_DIR" | awk '{print $1}')"

# 6. Prune local daily dumps beyond LOCAL_KEEP_COUNT (keep latest 2 days locally)
mapfile -t OLD_LOCAL < <(ls -1dt "$DAILY_DIR"/*/ 2>/dev/null | tail -n +$((LOCAL_KEEP_COUNT + 1)) || true)
for dir in "${OLD_LOCAL[@]}"; do
  rm -rf "$dir"
done

# 7. Encrypted off-site push to Cloudflare R2 via restic + automatic retention pruning
if [[ "${1:-}" != "--local-only" ]] \
   && [[ -n "${RESTIC_REPOSITORY:-}" ]] \
   && [[ -n "${RESTIC_PASSWORD:-}" ]] \
   && [[ -n "${AWS_ACCESS_KEY_ID:-}" ]] \
   && [[ -n "${AWS_SECRET_ACCESS_KEY:-}" ]] \
   && [[ "${AWS_ACCESS_KEY_ID}" != REPLACE_* ]] \
   && [[ "${AWS_SECRET_ACCESS_KEY}" != REPLACE_* ]]; then
  R2_CONFIGURED=1

  if ! restic cat config >/dev/null 2>&1; then
    echo "[$(date -Is)] Initializing new encrypted restic repository in R2..."
    restic init
  fi

  BACKUP_PATHS=(
    "$STAGE_DIR"
    "/etc/nginx"
    "/etc/letsencrypt"
    "/etc/cloudflared"
    "/etc/csf"
  )
  [[ -d "$PROJECT_DIR/storage" ]] && BACKUP_PATHS+=("$PROJECT_DIR/storage")
  [[ -d "$PROJECT_DIR/apps/api/storage" ]] && BACKUP_PATHS+=("$PROJECT_DIR/apps/api/storage")
  [[ -d "$PROJECT_DIR/shared/redis-data" ]] && BACKUP_PATHS+=("$PROJECT_DIR/shared/redis-data")

  restic backup \
    --host "indihub-vps" \
    --tag "daily" \
    --tag "1handindia" \
    --compression auto \
    "${BACKUP_PATHS[@]}"

  echo "[$(date -Is)] Pruning expired R2 snapshots (7 daily / 4 weekly / 6 monthly)..."
  restic forget \
    --host "indihub-vps" \
    --keep-daily 7 \
    --keep-weekly 4 \
    --keep-monthly 6 \
    --prune

  restic check

  R2_SNAPSHOT_COUNT="$(restic snapshots --json | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))')"
  echo "[$(date -Is)] R2 backup + prune complete (snapshots=$R2_SNAPSHOT_COUNT)."
else
  echo "[$(date -Is)] R2 credentials not set or --local-only passed; local backup succeeded ($LOCAL_BYTES bytes), skipping off-site R2 push."
fi

BACKUP_STATUS=1
echo "[$(date -Is)] 1HandIndia backup completed successfully."
