#!/usr/bin/env bash
set -euo pipefail

# Merge Next.js _next/static chunks into persistent shared/static_cache without wiping
# older chunk hashes. Pruning old chunks is strictly an explicit separate step.

CACHE_DIR="${STATIC_CACHE_DIR:-/var/www/indihub/shared/static_cache/_next/static}"
SOURCE_IMAGE=""
SOURCE_CONTAINER=""
SOURCE_DIR=""
PRUNE_DAYS=""
DRY_RUN="false"

usage() {
  cat <<'EOF'
Usage: sync-static-cache.sh [options]
  --from-image <image>         Extract /app/apps/web/.next/static from a built Docker image
  --from-container <container> Extract /app/apps/web/.next/static from a container
  --from-dir <dir>             Merge directly from a host directory
  --cache-dir <dir>            Target cache directory (default: /var/www/indihub/shared/static_cache/_next/static)
  --prune-older-than-days <N>  Separately remove cached files older than N days (never wipes current chunks)
  --dry-run                    Print planned actions without modifying files
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --from-image)
      SOURCE_IMAGE="${2:-}"
      shift 2
      ;;
    --from-container)
      SOURCE_CONTAINER="${2:-}"
      shift 2
      ;;
    --from-dir)
      SOURCE_DIR="${2:-}"
      shift 2
      ;;
    --cache-dir)
      CACHE_DIR="${2:-}"
      shift 2
      ;;
    --prune-older-than-days)
      PRUNE_DAYS="${2:-}"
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
      echo "Unknown argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

TMP_EXTRACT_DIR=""
cleanup() {
  if [[ -n "$TMP_EXTRACT_DIR" && -d "$TMP_EXTRACT_DIR" ]]; then
    rm -rf "$TMP_EXTRACT_DIR"
  fi
}
trap cleanup EXIT

mkdir -p "$CACHE_DIR"
chmod 755 "$(dirname "$(dirname "$CACHE_DIR")")" "$(dirname "$CACHE_DIR")" "$CACHE_DIR" 2>/dev/null || true

MERGE_SRC=""
if [[ -n "$SOURCE_IMAGE" ]]; then
  TMP_EXTRACT_DIR="$(mktemp -d)"
  TEMP_CONTAINER="indihub-static-extract-$$"
  docker create --name "$TEMP_CONTAINER" "$SOURCE_IMAGE" >/dev/null
  trap 'docker rm -f "$TEMP_CONTAINER" >/dev/null 2>&1 || true; cleanup' EXIT
  docker cp "$TEMP_CONTAINER:/app/apps/web/.next/static" "$TMP_EXTRACT_DIR/static"
  docker rm -f "$TEMP_CONTAINER" >/dev/null
  MERGE_SRC="$TMP_EXTRACT_DIR/static"
elif [[ -n "$SOURCE_CONTAINER" ]]; then
  TMP_EXTRACT_DIR="$(mktemp -d)"
  docker cp "$SOURCE_CONTAINER:/app/apps/web/.next/static" "$TMP_EXTRACT_DIR/static"
  MERGE_SRC="$TMP_EXTRACT_DIR/static"
elif [[ -n "$SOURCE_DIR" ]]; then
  MERGE_SRC="$SOURCE_DIR"
fi

if [[ -n "$MERGE_SRC" ]]; then
  if [[ ! -d "$MERGE_SRC" ]]; then
    echo "Static source directory not found: $MERGE_SRC" >&2
    exit 1
  fi
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Would merge static assets from $MERGE_SRC into $CACHE_DIR"
  else
    # Merge-only copy: adds new chunk hashes and preserves existing hashes for active tabs.
    cp -a "$MERGE_SRC"/. "$CACHE_DIR"/
    find "$CACHE_DIR" -type d -exec chmod 755 {} +
    find "$CACHE_DIR" -type f -exec chmod 644 {} +
    echo "Merged static chunks into $CACHE_DIR"
  fi
fi

if [[ -n "$PRUNE_DAYS" ]]; then
  if ! [[ "$PRUNE_DAYS" =~ ^[0-9]+$ ]] || [[ "$PRUNE_DAYS" -lt 1 ]]; then
    echo "Invalid --prune-older-than-days value: $PRUNE_DAYS" >&2
    exit 1
  fi
  if [[ "$DRY_RUN" == "true" ]]; then
    echo "[dry-run] Files in $CACHE_DIR older than ${PRUNE_DAYS} days:"
    find "$CACHE_DIR" -type f -mtime "+${PRUNE_DAYS}" -print
  else
    PRUNED_COUNT="$(find "$CACHE_DIR" -type f -mtime "+${PRUNE_DAYS}" -print -delete | wc -l)"
    find "$CACHE_DIR" -mindepth 1 -type d -empty -delete 2>/dev/null || true
    echo "Pruned $PRUNED_COUNT stale static file(s) older than ${PRUNE_DAYS} days from $CACHE_DIR"
  fi
fi
