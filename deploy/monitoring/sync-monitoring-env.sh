#!/usr/bin/env bash
set -euo pipefail

PROJECT_DIR="${PROJECT_DIR:-/var/www/indihub}"
ENV_FILE="${ENV_FILE:-$PROJECT_DIR/.env.production}"
MON_DIR="${MON_DIR:-$PROJECT_DIR/shared/monitoring}"
MON_ENV="$MON_DIR/.env.monitoring"

mkdir -p \
  "$MON_DIR" \
  "$MON_DIR/prometheus-data" \
  "$MON_DIR/grafana-data" \
  "$MON_DIR/loki-data/chunks" \
  "$MON_DIR/loki-data/rules" \
  "$MON_DIR/loki-data/compactor" \
  "$MON_DIR/loki-data/tsdb-index" \
  "$MON_DIR/loki-data/tsdb-cache" \
  "$MON_DIR/promtail-positions" \
  "$MON_DIR/textfile"
chmod 700 \
  "$MON_DIR" \
  "$MON_DIR/prometheus-data" \
  "$MON_DIR/grafana-data" \
  "$MON_DIR/loki-data" \
  "$MON_DIR/promtail-positions"
chmod 755 "$MON_DIR/textfile"

python3 - "$ENV_FILE" "$MON_ENV" <<'PY'
import pathlib, re, secrets, sys, urllib.parse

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
parsed_pg = urllib.parse.urlparse(clean_pg_dsn)
pg_host = f"{parsed_pg.hostname or '127.0.0.1'}:{parsed_pg.port or 5432}"
pg_user = urllib.parse.unquote(parsed_pg.username or "")
pg_pass = urllib.parse.unquote(parsed_pg.password or "")
pg_db = parsed_pg.path.lstrip("/")

redis_pw = src.get("REDIS_PASSWORD", "").strip()
redis_port = src.get("REDIS_PORT", "").strip() or "6379"
redis_addr = f"redis://127.0.0.1:{redis_port}"

gf_user = src.get("GF_SECURITY_ADMIN_USER", "").strip() or prev.get("GF_SECURITY_ADMIN_USER", "").strip() or "admin"
gf_pass = src.get("GF_SECURITY_ADMIN_PASSWORD", "").strip() or prev.get("GF_SECURITY_ADMIN_PASSWORD", "").strip() or secrets.token_hex(16)

smtp_enabled = src.get("GF_SMTP_ENABLED", "").strip() or prev.get("GF_SMTP_ENABLED", "").strip() or "false"
smtp_host = src.get("GF_SMTP_HOST", "").strip() or prev.get("GF_SMTP_HOST", "").strip()
smtp_user = src.get("GF_SMTP_USER", "").strip() or prev.get("GF_SMTP_USER", "").strip()
smtp_pass = src.get("GF_SMTP_PASSWORD", "").strip() or prev.get("GF_SMTP_PASSWORD", "").strip()
smtp_from_addr = src.get("GF_SMTP_FROM_ADDRESS", "").strip() or prev.get("GF_SMTP_FROM_ADDRESS", "").strip() or "no-reply@1handindia.com"
smtp_from_name = (src.get("GF_SMTP_FROM_NAME", "").strip() or prev.get("GF_SMTP_FROM_NAME", "").strip() or "1HandIndia-Alerts").replace(" ", "-")
smtp_tls = src.get("GF_SMTP_STARTTLS_POLICY", "").strip() or prev.get("GF_SMTP_STARTTLS_POLICY", "").strip() or "MandatoryStartTLS"

lines = [
    f"DATA_SOURCE_NAME={clean_pg_dsn}",
    f"GF_PG_HOST={pg_host}",
    f"GF_PG_USER={pg_user}",
    f"GF_PG_PASSWORD={pg_pass}",
    f"GF_PG_DATABASE={pg_db}",
    f"REDIS_ADDR={redis_addr}",
    f"REDIS_PASSWORD={redis_pw}",
    f"GF_SECURITY_ADMIN_USER={gf_user}",
    f"GF_SECURITY_ADMIN_PASSWORD={gf_pass}",
    f"GF_SMTP_ENABLED={smtp_enabled}",
    f"GF_SMTP_FROM_ADDRESS={smtp_from_addr}",
    f"GF_SMTP_FROM_NAME={smtp_from_name}",
    f"GF_SMTP_STARTTLS_POLICY={smtp_tls}",
]
if smtp_host:
    lines.append(f"GF_SMTP_HOST={smtp_host}")
if smtp_user:
    lines.append(f"GF_SMTP_USER={smtp_user}")
if smtp_pass:
    lines.append(f"GF_SMTP_PASSWORD={smtp_pass}")
mon_path.write_text("\n".join(lines) + "\n", encoding="utf-8")
mon_path.chmod(0o600)
print(f"Synced {mon_path} (chmod 600, GF_PG_HOST={pg_host}, GF_PG_DATABASE={pg_db}, GF_SECURITY_ADMIN_USER={gf_user}, GF_SECURITY_ADMIN_PASSWORD_LEN={len(gf_pass)}, GF_SMTP_ENABLED={smtp_enabled})")
PY
