#!/usr/bin/env bash
set -euo pipefail

# Zero-downtime Blue/Green deployment script for 1HandIndia Docker services.
# Blue  (Slot A): web 127.0.0.1:3005 | api 127.0.0.1:4001
# Green (Slot B): web 127.0.0.1:3006 | api 127.0.0.1:4002

PROJECT_DIR="${PROJECT_DIR:-/var/www/indihub}"
COMPOSE_FILE="${COMPOSE_FILE:-$PROJECT_DIR/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
NGINX_CONF="${NGINX_CONF:-/etc/nginx/sites-available/indihub.conf}"
BACKUP_DIR="${BACKUP_DIR:-/home/indihub/backups/deploy}"
STATIC_CACHE_DIR="${STATIC_CACHE_DIR:-$PROJECT_DIR/shared/static_cache/_next/static}"

TARGET_SLOT=""
RUN_MIGRATE="false"
PULL_IMAGES="false"
WITH_WORKER="false"
DRY_RUN="false"
DRAIN_SECONDS=15
PRUNE_STATIC_DAYS=""

NGINX_SWAPPED="false"

on_error() {
  local exit_code=$?
  if [[ "$NGINX_SWAPPED" != "true" ]]; then
    echo "ERROR (exit $exit_code): Aborted BEFORE Nginx swap — live slot and $NGINX_CONF remain untouched." >&2
  else
    echo "ERROR (exit $exit_code): Failure occurred AFTER Nginx reload; inspect containers and backups in $BACKUP_DIR." >&2
  fi
  exit "$exit_code"
}
trap on_error ERR

usage() {
  cat <<'EOF'
Usage: deploy-blue-green.sh [options]
  --slot blue|green          Explicit standby slot (auto-detected from Nginx if omitted)
  --migrate                  Run `prisma migrate deploy` explicitly before booting standby
  --pull                     Pull prebuilt images from registry instead of building locally
  --with-worker              Update the single indihub-worker container after Nginx cutover
  --drain-seconds <sec>      Wait before stopping previous slot (default: 15)
  --prune-static-days <N>    Prune static chunks older than N days after cutover (e.g. 7)
  --dry-run                  Print every planned action without executing changes
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --slot)
      TARGET_SLOT="${2:-}"
      shift 2
      ;;
    --migrate)
      RUN_MIGRATE="true"
      shift
      ;;
    --pull)
      PULL_IMAGES="true"
      shift
      ;;
    --with-worker)
      WITH_WORKER="true"
      shift
      ;;
    --drain-seconds)
      DRAIN_SECONDS="${2:-15}"
      shift 2
      ;;
    --prune-static-days)
      PRUNE_STATIC_DAYS="${2:-}"
      shift 2
      ;;
    --dry-run)
      DRY_RUN="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

run_cmd() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] $*"
  else
    "$@"
  fi
}

cd "$PROJECT_DIR"

if [[ ! -f "$COMPOSE_FILE" ]]; then
  echo "Missing compose file: $COMPOSE_FILE" >&2
  exit 1
fi
if [[ ! -f "$ENV_FILE" ]]; then
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Note: $ENV_FILE not found locally; would require it on VPS."
  else
    echo "Missing production env file: $ENV_FILE" >&2
    exit 1
  fi
fi

# Determine active slot from Nginx config
ACTIVE_SLOT="none"
if [[ -f "$NGINX_CONF" ]]; then
  if grep -q "127\.0\.0\.1:3005" "$NGINX_CONF"; then
    ACTIVE_SLOT="blue"
  elif grep -q "127\.0\.0\.1:3006" "$NGINX_CONF"; then
    ACTIVE_SLOT="green"
  fi
elif [[ "$DRY_RUN" != "true" ]]; then
  echo "Missing Nginx config: $NGINX_CONF" >&2
  exit 1
fi

if [[ -z "$TARGET_SLOT" ]]; then
  if [[ "$ACTIVE_SLOT" == "blue" ]]; then
    TARGET_SLOT="green"
  else
    TARGET_SLOT="blue"
  fi
fi

if [[ "$TARGET_SLOT" != "blue" && "$TARGET_SLOT" != "green" ]]; then
  echo "Invalid slot: $TARGET_SLOT (must be blue or green)" >&2
  exit 1
fi

if [[ "$TARGET_SLOT" == "blue" ]]; then
  STANDBY_WEB_PORT=3005
  STANDBY_API_PORT=4001
  OLD_SLOT="green"
else
  STANDBY_WEB_PORT=3006
  STANDBY_API_PORT=4002
  OLD_SLOT="blue"
fi

# Export production env vars so Compose build.secrets (NEXT_SERVER_ACTIONS_ENCRYPTION_KEY)
# and build.args (NEXT_PUBLIC_*) receive exact values, then pin per-build NEXT_DEPLOYMENT_ID.
if [[ -f "$ENV_FILE" ]]; then
  set -a
  # shellcheck source=/dev/null
  source "$ENV_FILE"
  set +a
fi

if [[ -z "${NEXT_SERVER_ACTIONS_ENCRYPTION_KEY:-}" ]]; then
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Warning: NEXT_SERVER_ACTIONS_ENCRYPTION_KEY is empty; must be set in $ENV_FILE before live build."
    export NEXT_SERVER_ACTIONS_ENCRYPTION_KEY=""
  else
    echo "NEXT_SERVER_ACTIONS_ENCRYPTION_KEY must be set in $ENV_FILE for blue/green build+runtime parity." >&2
    exit 1
  fi
fi

GIT_SHA="$(git -C "$PROJECT_DIR" rev-parse --short HEAD 2>/dev/null || echo "nogit")"
export NEXT_DEPLOYMENT_ID="${GIT_SHA}-${TARGET_SLOT}"

echo "=== 1HandIndia Blue/Green Deploy: active=$ACTIVE_SLOT -> standby=$TARGET_SLOT (web:$STANDBY_WEB_PORT, api:$STANDBY_API_PORT, deploymentId=$NEXT_DEPLOYMENT_ID, dryRun=$DRY_RUN) ==="

# 1. Explicit Prisma migrations (never executed inside container CMD)
if [[ "$RUN_MIGRATE" == "true" ]]; then
  echo "--- Step 1: Explicit prisma migrate deploy ---"
  run_cmd npx prisma migrate deploy --schema prisma/schema.prisma
  run_cmd npx prisma migrate status --schema prisma/schema.prisma
fi

# 2. Build (with nice/ionice priority protection) or pull standby images sequentially
COMPOSE_CMD=(docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE")
NICE_PREFIX=()
if command -v nice >/dev/null 2>&1; then
  NICE_PREFIX+=(nice -n 10)
fi
if command -v ionice >/dev/null 2>&1; then
  NICE_PREFIX+=(ionice -c2 -n7)
fi

if [[ "$PULL_IMAGES" == "true" ]]; then
  echo "--- Step 2: Pulling standby images ($TARGET_SLOT) ---"
  run_cmd "${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" pull
  if [[ "$WITH_WORKER" == "true" ]]; then
    run_cmd "${COMPOSE_CMD[@]}" --profile worker pull worker
  fi
else
  echo "--- Step 2: Building api-$TARGET_SLOT and web-$TARGET_SLOT (low CPU/IO priority) ---"
  run_cmd "${NICE_PREFIX[@]}" "${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" build "api-$TARGET_SLOT"
  run_cmd "${NICE_PREFIX[@]}" "${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" build "web-$TARGET_SLOT"
  if [[ "$WITH_WORKER" == "true" ]]; then
    echo "--- Building worker ---"
    run_cmd "${NICE_PREFIX[@]}" "${COMPOSE_CMD[@]}" --profile worker build worker
  fi
fi

# 3. Merge new static assets BEFORE starting/switching traffic (never wipe cache)
WEB_IMAGE="indihub-web:$TARGET_SLOT"
if [[ -f "$ENV_FILE" ]]; then
  RESOLVED_WEB_IMAGE="$("${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" config --images 2>/dev/null | grep -E "indihub-web:" | head -n 1 || true)"
  if [[ -n "$RESOLVED_WEB_IMAGE" ]]; then
    WEB_IMAGE="$RESOLVED_WEB_IMAGE"
  fi
fi
echo "--- Step 3: Merging _next/static from $WEB_IMAGE into $STATIC_CACHE_DIR ---"
if [[ "$DRY_RUN" == "true" ]]; then
  echo "[dry-run] STATIC_CACHE_DIR=$STATIC_CACHE_DIR bash $PROJECT_DIR/scripts/deploy/sync-static-cache.sh --from-image $WEB_IMAGE --dry-run"
else
  STATIC_CACHE_DIR="$STATIC_CACHE_DIR" bash "$PROJECT_DIR/scripts/deploy/sync-static-cache.sh" --from-image "$WEB_IMAGE"
fi

# 4. Boot standby slot (API first, wait healthy, then Web) and abort BEFORE Nginx swap on failure
WEB_PUBLIC_HOST="${NEXT_PUBLIC_WEB_URL:-https://1handindia.com}"
WEB_PUBLIC_HOST="${WEB_PUBLIC_HOST#http://}"
WEB_PUBLIC_HOST="${WEB_PUBLIC_HOST#https://}"
WEB_PUBLIC_HOST="${WEB_PUBLIC_HOST%%/*}"
WEB_PUBLIC_HOST="${WEB_PUBLIC_HOST:-1handindia.com}"

wait_for_service() {
  local container="$1"
  local url="$2"
  local label="$3"
  local proxy_root_url="${4:-}"
  if [[ "$DRY_RUN" == "true" ]]; then
    if [[ -n "$proxy_root_url" ]]; then
      echo "[dry-run] Wait for $container health==healthy, HTTP 200 at $url, and HTTP 200 at $proxy_root_url (Host: $WEB_PUBLIC_HOST, X-Forwarded-Proto: https) (abort before Nginx swap if unhealthy)"
    else
      echo "[dry-run] Wait for $container health==healthy and HTTP 200 at $url (abort before Nginx swap if unhealthy)"
    fi
    return 0
  fi
  local attempts=45
  for ((i=1; i<=attempts; i++)); do
    local health
    health="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo "missing")"
    local status_primary
    status_primary="$(curl -s -m 3 -o /dev/null -w '%{http_code}' "$url" || echo "000")"
    local status_proxy="200"
    if [[ -n "$proxy_root_url" ]]; then
      status_proxy="$(curl -s -m 5 -o /dev/null -w '%{http_code}' -H "Host: ${WEB_PUBLIC_HOST}" -H "X-Forwarded-Proto: https" "$proxy_root_url" || echo "000")"
    fi
    if [[ "$health" == "healthy" ]] && [[ "$status_primary" == "200" ]] && [[ "$status_proxy" == "200" ]]; then
      echo "$label healthy & responding ($url -> $status_primary${proxy_root_url:+, $proxy_root_url -> $status_proxy})"
      return 0
    fi
    sleep 2
  done
  echo "Timed out waiting for $label ($url${proxy_root_url:+, $proxy_root_url})" >&2
  "${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" logs --tail=50 "$label" || true
  return 1
}

echo "--- Step 4: Starting standby API (api-$TARGET_SLOT) ---"
run_cmd "${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" up -d --no-deps --force-recreate "api-$TARGET_SLOT"
wait_for_service "indihub-api-$TARGET_SLOT" "http://127.0.0.1:${STANDBY_API_PORT}/api/health" "api-$TARGET_SLOT"

echo "--- Step 5: Starting standby Web (web-$TARGET_SLOT) ---"
run_cmd "${COMPOSE_CMD[@]}" --profile "$TARGET_SLOT" up -d --no-deps --force-recreate "web-$TARGET_SLOT"
wait_for_service "indihub-web-$TARGET_SLOT" "http://127.0.0.1:${STANDBY_WEB_PORT}/robots.txt" "web-$TARGET_SLOT" "http://127.0.0.1:${STANDBY_WEB_PORT}/"

# 6. Timestamped backup + Nginx upstream swap + reload
TS="$(date +%Y%m%d_%H%M%S)"
NGINX_BACKUP="$BACKUP_DIR/indihub.conf.$TS.bak"
echo "--- Step 6: Backing up $NGINX_CONF -> $NGINX_BACKUP and swapping Nginx to web:$STANDBY_WEB_PORT / api:$STANDBY_API_PORT ---"
if [[ "$DRY_RUN" == "true" ]]; then
  echo "[dry-run] mkdir -p $BACKUP_DIR && cp $NGINX_CONF $NGINX_BACKUP"
  echo "[dry-run] Update upstream ports in $NGINX_CONF -> web:$STANDBY_WEB_PORT, api:$STANDBY_API_PORT"
  echo "[dry-run] sudo nginx -t && sudo systemctl reload nginx"
else
  mkdir -p "$BACKUP_DIR"
  cp "$NGINX_CONF" "$NGINX_BACKUP"

  TMP_NGINX="$(mktemp)"
  python3 - "$NGINX_CONF" "$TMP_NGINX" "$STANDBY_WEB_PORT" "$STANDBY_API_PORT" <<'PY'
import re, sys
src, dst, web_port, api_port = sys.argv[1:]
text = open(src, "r", encoding="utf-8").read()
updated = re.sub(r"127\.0\.0\.1:(3000|3005|3006)\b", f"127.0.0.1:{web_port}", text)
updated = re.sub(r"127\.0\.0\.1:(4000|4001|4002)\b", f"127.0.0.1:{api_port}", updated)
open(dst, "w", encoding="utf-8").write(updated)
PY

  sudo cp "$TMP_NGINX" "$NGINX_CONF"
  rm -f "$TMP_NGINX"

  if ! sudo nginx -t; then
    echo "nginx -t failed; restoring backup $NGINX_BACKUP" >&2
    sudo cp "$NGINX_BACKUP" "$NGINX_CONF"
    exit 1
  fi
  sudo systemctl reload nginx
  NGINX_SWAPPED="true"
  echo "Nginx reloaded -> web:$STANDBY_WEB_PORT, api:$STANDBY_API_PORT"
fi

# 7. Drain in-flight requests on old slot
echo "--- Step 7: Draining old slot for ${DRAIN_SECONDS}s ---"
run_cmd sleep "$DRAIN_SECONDS"

# 8. Safe single-instance worker update (never run two workers concurrently)
if [[ "$WITH_WORKER" == "true" ]]; then
  echo "--- Step 8: Updating single indihub-worker container ---"
  run_cmd "${COMPOSE_CMD[@]}" --profile worker stop worker || true
  run_cmd "${COMPOSE_CMD[@]}" --profile worker up -d --no-deps --force-recreate worker
fi

# 9. Retire previous standby slot containers (only if moving from blue<->green)
if [[ "$ACTIVE_SLOT" == "blue" || "$ACTIVE_SLOT" == "green" ]] && [[ "$OLD_SLOT" != "$TARGET_SLOT" ]]; then
  echo "--- Step 9: Stopping retired slot ($OLD_SLOT) ---"
  run_cmd "${COMPOSE_CMD[@]}" --profile "$OLD_SLOT" stop "web-$OLD_SLOT" "api-$OLD_SLOT" || true
  run_cmd "${COMPOSE_CMD[@]}" --profile "$OLD_SLOT" rm -f "web-$OLD_SLOT" "api-$OLD_SLOT" || true
fi

# 10. Clean dangling/unused images and optionally prune >7d static chunks
echo "--- Step 10: Pruning unused Docker images ---"
run_cmd docker image prune -f

if [[ -n "$PRUNE_STATIC_DAYS" ]]; then
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] STATIC_CACHE_DIR=$STATIC_CACHE_DIR bash $PROJECT_DIR/scripts/deploy/sync-static-cache.sh --prune-older-than-days $PRUNE_STATIC_DAYS --dry-run"
  else
    STATIC_CACHE_DIR="$STATIC_CACHE_DIR" bash "$PROJECT_DIR/scripts/deploy/sync-static-cache.sh" --prune-older-than-days "$PRUNE_STATIC_DAYS"
  fi
fi

echo "=== Deploy complete: active slot is now $TARGET_SLOT (deploymentId=$NEXT_DEPLOYMENT_ID) ==="
