#!/usr/bin/env bash
set -euo pipefail

if [[ "$(id -u)" -ne 0 ]]; then
  echo "Run with sudo: sudo $0" >&2
  exit 1
fi

ENV_FILE="/etc/indihub/backup.env"
if [[ ! -f "$ENV_FILE" ]]; then
  echo "Missing $ENV_FILE" >&2
  exit 1
fi

read -r -p "Cloudflare R2 Access Key ID: " R2_KEY_ID
read -r -s -p "Cloudflare R2 Secret Access Key (hidden): " R2_SECRET
echo ""

if [[ -z "$R2_KEY_ID" || -z "$R2_SECRET" ]]; then
  echo "Access Key ID and Secret Access Key are required." >&2
  exit 1
fi

python3 - "$ENV_FILE" "$R2_KEY_ID" "$R2_SECRET" <<'PY'
import pathlib, sys
p = pathlib.Path(sys.argv[1])
key_id = sys.argv[2].strip()
secret = sys.argv[3].strip()
lines = []
for raw in p.read_text(encoding="utf-8").splitlines():
    if raw.startswith("AWS_ACCESS_KEY_ID="):
        lines.append(f"AWS_ACCESS_KEY_ID={key_id}")
    elif raw.startswith("AWS_SECRET_ACCESS_KEY="):
        lines.append(f"AWS_SECRET_ACCESS_KEY={secret}")
    else:
        lines.append(raw)
p.write_text("\n".join(lines) + "\n", encoding="utf-8")
p.chmod(0o600)
PY

echo "Updated $ENV_FILE (chmod 600). Running first encrypted R2 backup & prune check..."
/usr/local/sbin/indihub-backup
echo "Running restore verification test..."
/usr/local/sbin/indihub-restore-test
echo "Done. R2 encrypted backups and restore drill are live."
