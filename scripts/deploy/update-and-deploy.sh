#!/usr/bin/env bash
set -euo pipefail

# Single-command updater and zero-downtime Blue/Green deployer for 1HandIndia VPS.
# Automates: optional .env.production backup/edit -> git pull --ff-only ->
# Prisma migration status check (+ pg_dump -Fc backup before --migrate) ->
# deploy-blue-green.sh (build/pull, static cache merge, standby healthcheck,
# Nginx reload, worker recreation, old-slot cleanup) -> live verification.

PROJECT_DIR="${PROJECT_DIR:-/var/www/indihub}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
DEPLOY_SCRIPT="${DEPLOY_SCRIPT:-$PROJECT_DIR/scripts/deploy/deploy-blue-green.sh}"
BACKUP_ROOT="${BACKUP_ROOT:-/home/indihub/backups}"
LOCK_FILE="${LOCK_FILE:-/tmp/indihub-deploy.lock}"

EDIT_ENV="false"
SKIP_PULL="false"
SKIP_MIGRATE_CHECK="false"
AUTO_MIGRATE="false"
PULL_IMAGES="false"
WITH_WORKER="true"
DRY_RUN="false"
REEXECED="false"
BRANCH=""
TARGET_SLOT=""
DRAIN_SECONDS=""
PRUNE_STATIC_DAYS="7"

ORIGINAL_ARGS=("$@")

usage() {
  cat <<'EOF'
Usage: bash scripts/deploy/update-and-deploy.sh [options]

Automated VPS update flow (env backup/edit, git pull, DB check, Blue/Green rebuild & swap):
  --edit-env                Back up .env.production and open it in $EDITOR/nano before deploying
  --env-only                Shortcut for --edit-env --skip-pull --skip-migrate-check
  --branch <name>           Git branch to pull (default: current checked-out branch)
  --skip-pull               Do not run git pull (deploy currently checked-out code)
  --migrate                 If pending Prisma migrations exist, take pg_dump -Fc backup and apply them
  --skip-migrate-check      Skip running `prisma migrate status` pre-check
  --slot blue|green         Override target standby slot (default: auto-alternate from Nginx)
  --pull                    Pull prebuilt registry images instead of building locally
  --no-worker               Leave indihub-worker untouched instead of recreating it
  --drain-seconds <sec>     Seconds to drain old slot before stopping (default: 15)
  --prune-static-days <N>   Prune cached chunks older than N days after deploy (0 to disable, default: 7)
  --dry-run                 Preview every step without modifying env, git, DB, Nginx, or containers
  -h, --help                Show this help
EOF
}

parse_args() {
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --edit-env)
        EDIT_ENV="true"
        shift
        ;;
      --env-only)
        EDIT_ENV="true"
        SKIP_PULL="true"
        SKIP_MIGRATE_CHECK="true"
        shift
        ;;
      --branch)
        BRANCH="${2:-}"
        shift 2
        ;;
      --skip-pull)
        SKIP_PULL="true"
        shift
        ;;
      --migrate)
        AUTO_MIGRATE="true"
        shift
        ;;
      --skip-migrate-check)
        SKIP_MIGRATE_CHECK="true"
        shift
        ;;
      --slot)
        TARGET_SLOT="${2:-}"
        shift 2
        ;;
      --pull)
        PULL_IMAGES="true"
        shift
        ;;
      --no-worker)
        WITH_WORKER="false"
        shift
        ;;
      --drain-seconds)
        DRAIN_SECONDS="${2:-}"
        shift 2
        ;;
      --prune-static-days)
        PRUNE_STATIC_DAYS="${2:-7}"
        shift 2
        ;;
      --dry-run)
        DRY_RUN="true"
        shift
        ;;
      --reexeced)
        REEXECED="true"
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
}

acquire_lock() {
  if [[ "$DRY_RUN" == "true" ]] || ! command -v flock >/dev/null 2>&1; then
    return 0
  fi
  exec 9>"$LOCK_FILE"
  if ! flock -n 9; then
    echo "ERROR: Another deploy is already running (lock held on $LOCK_FILE)." >&2
    exit 1
  fi
}

validate_prereqs() {
  cd "$PROJECT_DIR"
  if [[ ! -f "$DEPLOY_SCRIPT" ]]; then
    echo "ERROR: Missing deploy script: $DEPLOY_SCRIPT" >&2
    exit 1
  fi
  if [[ ! -f "$ENV_FILE" ]]; then
    if [[ "$DRY_RUN" == "true" ]]; then
      echo "[dry-run] Warning: $ENV_FILE not found locally; required on VPS."
      return 0
    fi
    echo "ERROR: Missing production env file: $ENV_FILE" >&2
    exit 1
  fi
}

load_and_validate_env() {
  if [[ ! -f "$ENV_FILE" ]]; then
    return 0
  fi

  set -a
  # shellcheck source=/dev/null
  source "$ENV_FILE"
  set +a

  if [[ "$DRY_RUN" == "true" ]]; then
    return 0
  fi

  local missing=()
  [[ -n "${DATABASE_URL:-}" ]] || missing+=("DATABASE_URL")
  [[ -n "${NEXT_SERVER_ACTIONS_ENCRYPTION_KEY:-}" ]] || missing+=("NEXT_SERVER_ACTIONS_ENCRYPTION_KEY")
  [[ -n "${WORKER_INTERNAL_API_URL:-}" ]] || missing+=("WORKER_INTERNAL_API_URL")

  if [[ ${#missing[@]} -gt 0 ]]; then
    echo "ERROR: Required variable(s) missing/empty in $ENV_FILE: ${missing[*]}" >&2
    exit 1
  fi

  if [[ "$PULL_IMAGES" != "true" && "${DOCKER_BUILD_NETWORK:-}" != "host" ]]; then
    echo "WARNING: DOCKER_BUILD_NETWORK is '${DOCKER_BUILD_NETWORK:-unset}' (on CSF VPS hosts, 'host' is recommended)." >&2
  fi
}

backup_and_maybe_edit_env() {
  if [[ "$REEXECED" == "true" ]] || [[ ! -f "$ENV_FILE" ]]; then
    return 0
  fi

  local env_backup_dir="$BACKUP_ROOT/env"
  local ts
  ts="$(date +%Y%m%d_%H%M%S)"
  local env_backup="$env_backup_dir/env.production.${ts}.bak"

  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Would back up $ENV_FILE -> $env_backup (mode 600)"
    if [[ "$EDIT_ENV" == "true" ]]; then
      echo "[dry-run] Would open $ENV_FILE in ${EDITOR:-nano}"
    fi
    return 0
  fi

  mkdir -p "$env_backup_dir"
  cp -p "$ENV_FILE" "$env_backup"
  chmod 600 "$env_backup"
  echo "Backed up $ENV_FILE -> $env_backup"

  if [[ "$EDIT_ENV" == "true" ]]; then
    "${EDITOR:-nano}" "$ENV_FILE"
  fi
}

pull_updates() {
  if [[ "$SKIP_PULL" == "true" ]]; then
    echo "--- Skipping git pull (--skip-pull) ---"
    return 0
  fi

  local branch="$BRANCH"
  if [[ -z "$branch" ]]; then
    branch="$(git -C "$PROJECT_DIR" symbolic-ref --short HEAD 2>/dev/null || true)"
  fi
  if [[ -z "$branch" ]]; then
    echo "ERROR: Detached HEAD; specify --branch <name> or --skip-pull." >&2
    exit 1
  fi

  local remote
  remote="$(git -C "$PROJECT_DIR" config "branch.${branch}.remote" 2>/dev/null || echo "origin")"

  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Would verify clean tracked working tree and run: git -C $PROJECT_DIR pull --ff-only $remote $branch"
    return 0
  fi

  if ! git -C "$PROJECT_DIR" diff --quiet || ! git -C "$PROJECT_DIR" diff --cached --quiet; then
    echo "ERROR: Tracked files in $PROJECT_DIR have uncommitted modifications. Commit/stash or pass --skip-pull." >&2
    git -C "$PROJECT_DIR" status -s >&2
    exit 1
  fi

  local old_sha new_sha
  old_sha="$(git -C "$PROJECT_DIR" rev-parse HEAD)"
  echo "--- Pulling $remote/$branch (fast-forward only) ---"
  git -C "$PROJECT_DIR" pull --ff-only "$remote" "$branch"
  new_sha="$(git -C "$PROJECT_DIR" rev-parse HEAD)"

  if [[ "$old_sha" != "$new_sha" && "$REEXECED" != "true" ]]; then
    if git -C "$PROJECT_DIR" diff --name-only "$old_sha" "$new_sha" | grep -qx "scripts/deploy/update-and-deploy.sh"; then
      echo "--- update-and-deploy.sh was updated by git pull; re-executing latest version ---"
      if [[ "$EDIT_ENV" == "true" ]]; then
        echo "Note: .env.production was already edited before pull; re-running without re-opening editor."
      fi
      exec bash "$PROJECT_DIR/scripts/deploy/update-and-deploy.sh" --reexeced --skip-pull "${ORIGINAL_ARGS[@]}"
    fi
  fi
}

backup_db_before_migrate() {
  local ts dump_dir dump_file
  ts="$(date +%Y%m%d_%H%M%S)"
  dump_dir="$BACKUP_ROOT/pre-migrate-$ts"
  dump_file="$dump_dir/indihub_staging.dump"

  mkdir -p "$dump_dir"
  echo "--- Taking pg_dump -Fc backup before applying migrations ---"
  pg_dump -Fc "${DATABASE_URL%%\?*}" -f "$dump_file"
  chmod 600 "$dump_file"

  if [[ ! -s "$dump_file" ]]; then
    echo "ERROR: Backup dump is empty: $dump_file" >&2
    exit 1
  fi
  if command -v pg_restore >/dev/null 2>&1; then
    pg_restore --list "$dump_file" >/dev/null
  fi
  ls -lh "$dump_file"
}

check_and_prepare_migrations() {
  MIGRATE_ARG=()

  if [[ "$SKIP_MIGRATE_CHECK" == "true" ]]; then
    echo "--- Skipping Prisma migration check (--skip-migrate-check) ---"
    return 0
  fi

  if [[ "$DRY_RUN" == "true" ]]; then
    if [[ "$AUTO_MIGRATE" == "true" ]]; then
      echo "[dry-run] Would run npx prisma migrate status; if pending, take pg_dump -Fc backup and pass --migrate"
      MIGRATE_ARG+=(--migrate)
    else
      echo "[dry-run] Would run npx prisma migrate status --schema prisma/schema.prisma"
    fi
    return 0
  fi

  echo "--- Checking Prisma migration status ---"
  local status_output rc=0
  status_output="$(npx prisma migrate status --schema prisma/schema.prisma 2>&1)" || rc=$?
  echo "$status_output"

  if [[ $rc -eq 0 ]]; then
    return 0
  fi

  if grep -qi "not yet been applied" <<<"$status_output"; then
    if [[ "$AUTO_MIGRATE" == "true" ]]; then
      backup_db_before_migrate
      MIGRATE_ARG+=(--migrate)
      return 0
    fi

    if [[ -t 0 ]]; then
      local reply=""
      read -r -p "Pending Prisma migrations detected. Take pg_dump -Fc backup and apply migrations now? [y/N]: " reply
      if [[ "$reply" =~ ^[Yy]([Ee][Ss])?$ ]]; then
        backup_db_before_migrate
        MIGRATE_ARG+=(--migrate)
        return 0
      fi
    fi

    echo "ERROR: Pending Prisma migrations must be backed up and approved before deploying. Re-run with --migrate after reviewing." >&2
    exit 1
  fi

  echo "ERROR: Prisma migrate status failed unexpectedly; aborting before build." >&2
  exit 1
}

prime_sudo() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Would refresh sudo credentials via sudo -v"
    return 0
  fi
  echo "--- Verifying sudo permissions for Nginx reload ---"
  sudo -v
}

run_blue_green_deploy() {
  local args=()
  [[ -z "$TARGET_SLOT" ]] || args+=(--slot "$TARGET_SLOT")
  [[ "$PULL_IMAGES" != "true" ]] || args+=(--pull)
  [[ "$WITH_WORKER" != "true" ]] || args+=(--with-worker)
  [[ -z "$DRAIN_SECONDS" ]] || args+=(--drain-seconds "$DRAIN_SECONDS")
  [[ -z "$PRUNE_STATIC_DAYS" || "$PRUNE_STATIC_DAYS" == "0" ]] || args+=(--prune-static-days "$PRUNE_STATIC_DAYS")
  [[ "$DRY_RUN" != "true" ]] || args+=(--dry-run)
  if [[ ${#MIGRATE_ARG[@]} -gt 0 ]]; then
    args+=("${MIGRATE_ARG[@]}")
  fi

  echo "--- Running deploy-blue-green.sh ${args[*]} ---"
  bash "$DEPLOY_SCRIPT" "${args[@]}"
}

verify_live_deployment() {
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Would verify active Docker containers, health endpoints, /seller/orders auth redirect, and worker logs"
    return 0
  fi

  local web_url api_url worker_url latest_nginx_bak
  web_url="${NEXT_PUBLIC_WEB_URL:-https://1handindia.com}"
  web_url="${web_url%/}"
  api_url="${NEXT_PUBLIC_API_URL:-https://api.1handindia.com}"
  api_url="${api_url%/}"
  worker_url="${WORKER_INTERNAL_API_URL:-http://127.0.0.1:4099}"
  worker_url="${worker_url%/}"

  echo "--- Post-deploy live verification ---"
  docker ps --format 'table {{.Names}}\t{{.Status}}'

  echo "API health (${api_url}/api/health):"
  curl -fsSL "${api_url}/api/health" && echo ""

  echo "Worker loopback (${worker_url}/api/health):"
  curl -fsSL "${worker_url}/api/health" && echo ""

  local root_code seller_code
  root_code="$(curl -sS -o /dev/null -w '%{http_code}' "${web_url}/")"
  seller_code="$(curl -sS -o /dev/null -w '%{http_code}' "${web_url}/seller/orders")"
  echo "Web routes: ${web_url}/ -> HTTP ${root_code}, ${web_url}/seller/orders -> HTTP ${seller_code}"

  if [[ "$root_code" != "200" ]]; then
    echo "ERROR: Live web root returned HTTP $root_code (expected 200)." >&2
    exit 1
  fi

  if [[ "$WITH_WORKER" == "true" ]]; then
    echo "--- Recent indihub-worker logs ---"
    docker compose -f "$PROJECT_DIR/docker-compose.prod.yml" --env-file "$ENV_FILE" logs --tail=15 worker
  fi

  latest_nginx_bak="$(ls -t "$BACKUP_ROOT"/deploy/indihub.conf.*.bak 2>/dev/null | head -n 1 || true)"
  if [[ -n "$latest_nginx_bak" ]]; then
    echo "Latest Nginx rollback backup: $latest_nginx_bak"
  fi
}

main() {
  parse_args "$@"
  acquire_lock
  validate_prereqs
  backup_and_maybe_edit_env
  load_and_validate_env
  pull_updates
  load_and_validate_env
  check_and_prepare_migrations
  prime_sudo
  run_blue_green_deploy
  verify_live_deployment
  echo "=== Update and Blue/Green deploy finished cleanly ==="
}

main "$@"
