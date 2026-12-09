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
DAILY_DIR="${BACKUP_ROOT:-/var/backups/indihub}/daily"
TEXTFILE_DIR="${TEXTFILE_DIR:-$PROJECT_DIR/shared/monitoring/textfile}"
PROM_FILE="$TEXTFILE_DIR/indihub_restore_test.prom"
LOCK_FILE="${RESTORE_LOCK_FILE:-/run/indihub-restore-test.lock}"

mkdir -p "$TEXTFILE_DIR"
chmod 755 "$TEXTFILE_DIR"

exec 9>"$LOCK_FILE"
if ! flock -n 9; then
  echo "Another indihub-restore-test instance is already running." >&2
  exit 1
fi

START_TS="$(date +%s)"
PREV_SUCCESS_TS=0
if [[ -f "$PROM_FILE" ]]; then
  PREV_SUCCESS_TS="$(awk '/^indihub_restore_test_last_success_timestamp /{print $2}' "$PROM_FILE" 2>/dev/null || echo 0)"
fi
[[ "$PREV_SUCCESS_TS" =~ ^[0-9]+$ ]] || PREV_SUCCESS_TS=0

RESTORE_STATUS=0
TABLES_PROD=0
TABLES_STAGING=0
USERS_PROD=0
USERS_STAGING=0

cleanup() {
  local end_ts duration success_ts tmp_prom
  sudo -u postgres dropdb -p 5432 --if-exists indihub_restore_test >/dev/null 2>&1 || true
  sudo -u postgres dropdb -p 5432 --if-exists indihub_staging_restore_test >/dev/null 2>&1 || true

  end_ts="$(date +%s)"
  duration=$((end_ts - START_TS))
  success_ts="$PREV_SUCCESS_TS"
  if [[ "$RESTORE_STATUS" -eq 1 ]]; then
    success_ts="$end_ts"
  fi
  tmp_prom="${PROM_FILE}.tmp.$$"
  cat > "$tmp_prom" <<EOF
# HELP indihub_restore_test_last_status 1 if monthly pg_restore verification passed, 0 if failed
# TYPE indihub_restore_test_last_status gauge
indihub_restore_test_last_status $RESTORE_STATUS
# HELP indihub_restore_test_last_success_timestamp Unix timestamp of last successful pg_restore verification
# TYPE indihub_restore_test_last_success_timestamp gauge
indihub_restore_test_last_success_timestamp $success_ts
# HELP indihub_restore_test_duration_seconds Duration of last pg_restore test in seconds
# TYPE indihub_restore_test_duration_seconds gauge
indihub_restore_test_duration_seconds $duration
# HELP indihub_restore_test_table_count Public tables count verified inside restored scratch database
# TYPE indihub_restore_test_table_count gauge
indihub_restore_test_table_count{db="indihub"} $TABLES_PROD
indihub_restore_test_table_count{db="indihub_staging"} $TABLES_STAGING
# HELP indihub_restore_test_user_count Users count verified inside restored scratch database
# TYPE indihub_restore_test_user_count gauge
indihub_restore_test_user_count{db="indihub"} $USERS_PROD
indihub_restore_test_user_count{db="indihub_staging"} $USERS_STAGING
EOF
  chmod 644 "$tmp_prom"
  mv -f "$tmp_prom" "$PROM_FILE"
}
trap cleanup EXIT

LATEST_DIR="$(ls -1dt "$DAILY_DIR"/*/ 2>/dev/null | head -n 1 || true)"
if [[ -z "$LATEST_DIR" || ! -d "${LATEST_DIR}postgres" ]]; then
  echo "No local backup directory found under $DAILY_DIR" >&2
  exit 1
fi

echo "[$(date -Is)] Verifying checksums in ${LATEST_DIR}postgres..."
(cd "${LATEST_DIR}postgres" && sha256sum -c SHA256SUMS)

test_one_db() {
  local dump_file="$1"
  local scratch_db="$2"
  local tbl_var="$3"
  local usr_var="$4"

  if [[ ! -f "$dump_file" ]]; then
    return 0
  fi

  sudo -u postgres dropdb -p 5432 --if-exists "$scratch_db"
  sudo -u postgres createdb -p 5432 "$scratch_db"
  sudo -u postgres pg_restore -p 5432 -Fc --no-owner --no-acl --exit-on-error --dbname="$scratch_db" < "$dump_file"

  local tcnt ucnt
  tcnt="$(sudo -u postgres psql -p 5432 -tAc "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public'" "$scratch_db")"
  ucnt="$(sudo -u postgres psql -p 5432 -tAc "SELECT COUNT(*) FROM users" "$scratch_db" 2>/dev/null || echo 0)"
  if [[ "$tcnt" -lt 10 ]]; then
    echo "Unexpectedly low table count ($tcnt) in $scratch_db" >&2
    exit 1
  fi
  printf -v "$tbl_var" '%s' "$tcnt"
  printf -v "$usr_var" '%s' "$ucnt"
  sudo -u postgres dropdb -p 5432 --if-exists "$scratch_db"
}

test_one_db "${LATEST_DIR}postgres/indihub.dump" "indihub_restore_test" TABLES_PROD USERS_PROD
test_one_db "${LATEST_DIR}postgres/indihub_staging.dump" "indihub_staging_restore_test" TABLES_STAGING USERS_STAGING

RESTORE_STATUS=1
echo "[$(date -Is)] Monthly pg_restore drill passed (indihub tables=$TABLES_PROD users=$USERS_PROD, indihub_staging tables=$TABLES_STAGING users=$USERS_STAGING)."
