#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo: sudo bash $0" >&2
  exit 1
fi

REPO_DIR="/var/www/indihub"
BACKUP_DIR="$REPO_DIR/deploy/backup"
ENV_FILE="/etc/indihub/backup.env"

echo "=== 1. Installing restic & dependencies ==="
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq restic curl python3

echo "=== 2. Installing backup & restore scripts into /usr/local/sbin ==="
for pair in \
  "indihub-backup.sh:/usr/local/sbin/indihub-backup" \
  "indihub-restore-test.sh:/usr/local/sbin/indihub-restore-test" \
  "indihub-backup-set-r2.sh:/usr/local/sbin/indihub-backup-set-r2"; do
  src="${pair%%:*}"
  dst="${pair##*:}"
  tr -d '\r' < "$BACKUP_DIR/$src" > "$dst"
  chmod 750 "$dst"
  chown root:root "$dst"
done

echo "=== 3. Preparing /etc/indihub/backup.env (chmod 600) ==="
mkdir -p /etc/indihub
chmod 700 /etc/indihub
if [[ ! -f "$ENV_FILE" ]]; then
  RESTIC_PW="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
  cat > "$ENV_FILE" <<EOF
R2_ACCOUNT_ID=a08edd6664ac79965b9bf3f99d7dcd2d
R2_BUCKET=indihub-vps-backups
RESTIC_REPOSITORY=s3:https://a08edd6664ac79965b9bf3f99d7dcd2d.r2.cloudflarestorage.com/indihub-vps-backups
RESTIC_PASSWORD=$RESTIC_PW
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
EOF
  chmod 600 "$ENV_FILE"
  chown root:root "$ENV_FILE"
  echo "Created $ENV_FILE with generated AES-256 RESTIC_PASSWORD (save a copy offline using: sudo cat $ENV_FILE)."
else
  chmod 600 "$ENV_FILE"
  echo "Preserved existing $ENV_FILE."
fi

echo "=== 4. Installing systemd services and timers ==="
for unit in indihub-backup.service indihub-backup.timer indihub-restore-test.service indihub-restore-test.timer; do
  tr -d '\r' < "$BACKUP_DIR/systemd/$unit" > "/etc/systemd/system/$unit"
  chmod 644 "/etc/systemd/system/$unit"
done

systemctl daemon-reload
systemctl enable --now indihub-backup.timer indihub-restore-test.timer

echo "=== 5. Verifying local backup & pg_restore drill ==="
/usr/local/sbin/indihub-backup --local-only
/usr/local/sbin/indihub-restore-test

echo "=== 6. Checking R2 credentials ==="
set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a
if [[ -z "${AWS_ACCESS_KEY_ID:-}" || -z "${AWS_SECRET_ACCESS_KEY:-}" ]]; then
  echo ""
  echo "R2 API keys are not set yet in $ENV_FILE."
  echo "Enter your Cloudflare R2 Token (scoped to bucket indihub-vps-backups) now to initialize and push your first encrypted R2 backup:"
  /usr/local/sbin/indihub-backup-set-r2
else
  /usr/local/sbin/indihub-backup
fi

echo ""
systemctl list-timers indihub-backup.timer indihub-restore-test.timer --no-pager
