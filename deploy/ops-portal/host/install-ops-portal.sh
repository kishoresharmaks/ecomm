#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo: sudo bash $0" >&2
  exit 1
fi

REPO_DIR="/var/www/indihub"
OPS_DIR="$REPO_DIR/deploy/ops-portal"
HOST_DIR="$OPS_DIR/host"
STATE_DIR="$REPO_DIR/shared/ops-portal"
ENV_FILE="/etc/indihub/ops-portal.env"

echo "=== 1. Preparing state directory ($STATE_DIR) ==="
mkdir -p "$STATE_DIR"
chown -R indihub:indihub "$STATE_DIR"
chmod 750 "$STATE_DIR"
shopt -s nullglob
for f in "$STATE_DIR"/audit*.jsonl "$STATE_DIR"/r2-cache.json; do
  chmod 600 "$f"
done
shopt -u nullglob

echo "=== 2. Installing dependencies & building standalone Ops Portal bundle ==="
NODE_BIN="$(su - indihub -c 'command -v node' 2>/dev/null || command -v node || true)"
PNPM_BIN="$(su - indihub -c 'command -v pnpm' 2>/dev/null || command -v pnpm || true)"
if [[ -z "$NODE_BIN" || ! -x "$NODE_BIN" ]]; then
  echo "ERROR: node binary not found on host." >&2
  exit 1
fi
if [[ -z "$PNPM_BIN" || ! -x "$PNPM_BIN" ]]; then
  echo "ERROR: pnpm binary not found on host." >&2
  exit 1
fi

su - indihub -c "CI=true '$PNPM_BIN' --dir '$OPS_DIR' install --frozen-lockfile || CI=true '$PNPM_BIN' --dir '$OPS_DIR' install"
su - indihub -c "'$PNPM_BIN' --dir '$OPS_DIR' run build"

echo "=== 3. Installing strict root helper (/usr/local/sbin/indihub-ops-exec) ==="
tr -d '\r' < "$HOST_DIR/indihub-ops-exec.sh" > /usr/local/sbin/indihub-ops-exec
chown root:root /usr/local/sbin/indihub-ops-exec
chmod 750 /usr/local/sbin/indihub-ops-exec

echo "=== 4. Writing scoped sudoers rule (/etc/sudoers.d/indihub-ops) ==="
TMP_SUDO="$(mktemp)"
cat > "$TMP_SUDO" <<'EOF'
# Allow 1HandIndia Ops Portal service user to invoke only the strict wrapper
indihub ALL=(root) NOPASSWD: /usr/local/sbin/indihub-ops-exec
EOF
chmod 440 "$TMP_SUDO"
visudo -cf "$TMP_SUDO"
mv -f "$TMP_SUDO" /etc/sudoers.d/indihub-ops
chown root:root /etc/sudoers.d/indihub-ops
chmod 440 /etc/sudoers.d/indihub-ops

echo "=== 5. Writing /etc/indihub/ops-portal.env (chmod 600) ==="
mkdir -p /etc/indihub
chmod 700 /etc/indihub
cat > "$ENV_FILE" <<'EOF'
NODE_ENV=production
OPS_HOST=127.0.0.1
OPS_PORT=3500
OPS_STATE_DIR=/var/www/indihub/shared/ops-portal
OPS_REPO_DIR=/var/www/indihub
OPS_TEXTFILE_DIR=/var/www/indihub/shared/monitoring/textfile
OPS_EXEC_BIN=/usr/local/sbin/indihub-ops-exec
OPS_CF_TEAM_DOMAIN=https://proud-band-92d7.cloudflareaccess.com
OPS_CF_AUD_TAG=cf66b7b88686de0f052dde8e577e3d8a4d09f1e3f0d5a7ab4e7de658a175c0bb
OPS_ALLOWED_EMAILS=vsgroupstn@gmail.com,krishkishoreks@gmail.com
OPS_EXPECTED_ORIGIN=https://dev-prod.1handindia.com
OPS_DISABLE_AUTH=false
EOF
chown root:root "$ENV_FILE"
chmod 600 "$ENV_FILE"

echo "=== 6. Installing & starting systemd service (indihub-ops.service) ==="
tr -d '\r' < "$HOST_DIR/indihub-ops.service" \
  | sed "s|ExecStart=/usr/bin/node |ExecStart=${NODE_BIN} |" \
  > /etc/systemd/system/indihub-ops.service
chmod 644 /etc/systemd/system/indihub-ops.service
systemctl daemon-reload
systemctl enable --now indihub-ops.service
systemctl restart indihub-ops.service

echo "=== 7. Verifying loopback binding & healthz ==="
for i in $(seq 1 15); do
  if curl -fsS http://127.0.0.1:3500/healthz >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

curl -fsS http://127.0.0.1:3500/healthz
echo ""
ss -tlnp | grep ':3500' || true
systemctl status indihub-ops.service --no-pager -l | head -n 18
