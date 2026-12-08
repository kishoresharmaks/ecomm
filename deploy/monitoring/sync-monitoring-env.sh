#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/var/www/indihub}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
MON_DIR="${MON_DIR:-$PROJECT_DIR/shared/monitoring}"
MON_ENV="$MON_DIR/.env.monitoring"

mkdir -p "$MON_DIR" "$MON_DIR/prometheus-data" "$MON_DIR/grafana-data"
chmod 700 "$MON_DIR" "$MON_DIR/prometheus-data" "$MON_DIR/grafana-data"

python3 - "$ENV_FILE" "$MON_ENV" <<'PY'
import pathlib, re, secrets, sys

env_path = pathlib.Path(sys.argv[1])
mon_path = pathlib.Path(sys.argv[2])

if not env_path.exists():
    raise SystemExit(f"Missing {env_path}")

def parse_env(path: pathlib.Path) -> dict[str, str]:
    vals: dict[str, str] = {}
    if not path.exists():
        return vals
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip()
        if len(v) >= 2 and ((v[0] == '"' and v[-1] == '"') or (v[0] == "'" and v[-1] == "'")):
            v = v[1:-1]
        vals[k] = v
    return vals

src = parse_env(env_path)
prev = parse_env(mon_path)

db_url = src.get("DATABASE_URL", "").strip()
if not db_url:
    raise SystemExit("DATABASE_URL must be set in .env.production")

clean_pg_dsn = re.sub(r"\?.*$", "", db_url) + "?sslmode=disable"
redis_pw = src.get("REDIS_PASSWORD", "").strip()
redis_port = src.get("REDIS_PORT", "").strip() or "6379"
redis_addr = f"redis://127.0.0.1:{redis_port}"

gf_user = src.get("GF_SECURITY_ADMIN_USER", "").strip() or prev.get("GF_SECURITY_ADMIN_USER", "").strip() or "admin"
gf_pass = src.get("GF_SECURITY_ADMIN_PASSWORD", "").strip() or prev.get("GF_SECURITY_ADMIN_PASSWORD", "").strip() or secrets.token_hex(16)

lines = [
    f"DATA_SOURCE_NAME={clean_pg_dsn}",
    f"REDIS_ADDR={redis_addr}",
    f"REDIS_PASSWORD={redis_pw}",
    f"GF_SECURITY_ADMIN_USER={gf_user}",
    f"GF_SECURITY_ADMIN_PASSWORD={gf_pass}",
]
mon_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
mon_path.chmod(0o600)
print(f"Synced {mon_path} (chmod 600, GF_SECURITY_ADMIN_USER={gf_user}, GF_SECURITY_ADMIN_PASSWORD_LEN={len(gf_pass)})")
PY
