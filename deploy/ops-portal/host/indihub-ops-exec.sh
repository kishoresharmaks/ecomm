#!/usr/bin/env bash
set -euo pipefail

export PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export LC_ALL="C.UTF-8"
IFS=$' \t\n'
umask 077

unset BASH_ENV ENV CDPATH GLOBIGNORE RESTIC_PASSWORD RESTIC_REPOSITORY AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY || true

if [[ "$(id -u)" -ne 0 ]]; then
  echo "indihub-ops-exec must run as root" >&2
  exit 1
fi

CMD="${1:-}"
if [[ -z "$CMD" ]]; then
  echo "Missing subcommand" >&2
  exit 2
fi
shift

BACKUP_ENV_FILE="/etc/indihub/backup.env"
DAILY_DIR="/var/backups/indihub/daily"
export XDG_CACHE_HOME="/var/cache/indihub-ops-restic"
mkdir -p "$XDG_CACHE_HOME"
chmod 700 "$XDG_CACHE_HOME"

require_argc() {
  local expected="$1"
  local actual="$2"
  if [[ "$actual" -ne "$expected" ]]; then
    echo "Unexpected argument count (expected $expected, got $actual)" >&2
    exit 2
  fi
}

case "$CMD" in
  r2-snapshots)
    require_argc 0 "$#"
    if [[ ! -f "$BACKUP_ENV_FILE" ]]; then
      echo '{"configured":false,"snapshots":[],"stats":null,"error":"backup.env missing"}'
      exit 0
    fi
    set -a
    # shellcheck disable=SC1090
    source "$BACKUP_ENV_FILE"
    set +a
    if [[ -z "${AWS_ACCESS_KEY_ID:-}" || -z "${AWS_SECRET_ACCESS_KEY:-}" || -z "${RESTIC_REPOSITORY:-}" || -z "${RESTIC_PASSWORD:-}" ]]; then
      echo '{"configured":false,"snapshots":[],"stats":null,"error":"R2 credentials not configured"}'
      exit 0
    fi
    exec python3 - <<'PY'
import json, re, subprocess

def redact(txt):
    txt = re.sub(r"\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+", r"\1 [REDACTED]", txt, flags=re.I)
    txt = re.sub(r"\b(AWS_SECRET_ACCESS_KEY|AWS_ACCESS_KEY_ID|RESTIC_PASSWORD)=[^\s\"']+", r"\1=[REDACTED]", txt, flags=re.I)
    return txt

def run_json(args):
    p = subprocess.run(args, capture_output=True, text=True, timeout=45)
    if p.returncode != 0:
        raise RuntimeError(redact((p.stderr or p.stdout or "restic failed").strip()))
    return json.loads(p.stdout)

try:
    snaps = run_json(["restic", "snapshots", "--json"])
    stats = None
    try:
        stats = run_json(["restic", "stats", "--mode", "restore-size", "--json"])
    except Exception:
        stats = None
    out = []
    for s in snaps:
        if not isinstance(s, dict):
            continue
        out.append({
            "id": str(s.get("id", "")),
            "shortId": str(s.get("short_id", str(s.get("id", ""))[:8])),
            "time": str(s.get("time", "")),
            "hostname": str(s.get("hostname", "")),
            "tags": [str(t) for t in (s.get("tags") or [])],
            "paths": [str(p) for p in (s.get("paths") or [])],
        })
    out.sort(key=lambda x: x["time"], reverse=True)
    print(json.dumps({
        "configured": True,
        "snapshots": out,
        "stats": stats,
        "error": None,
    }))
except Exception as exc:
    print(json.dumps({
        "configured": True,
        "snapshots": [],
        "stats": None,
        "error": redact(str(exc))[:300],
    }))
PY
    ;;

  r2-ls)
    require_argc 1 "$#"
    SNAP_ID="${1:-}"
    if [[ ! "$SNAP_ID" =~ ^([a-f0-9]{8,64}|latest)$ ]]; then
      echo "Invalid snapshot id" >&2
      exit 2
    fi
    if [[ ! -f "$BACKUP_ENV_FILE" ]]; then
      echo "backup.env missing" >&2
      exit 1
    fi
    set -a
    # shellcheck disable=SC1090
    source "$BACKUP_ENV_FILE"
    set +a
    export OPS_SNAP_ID="$SNAP_ID"
    exec python3 - <<'PY'
import json, os, posixpath, subprocess

snap_id = os.environ["OPS_SNAP_ID"]
p = subprocess.run(
    ["restic", "ls", "--json", snap_id],
    capture_output=True,
    text=True,
    timeout=45,
)
if p.returncode != 0:
    raise SystemExit((p.stderr or p.stdout or "restic ls failed").strip()[:300])

entries = []
truncated = False
for line in p.stdout.splitlines():
    if not line.strip():
        continue
    try:
        obj = json.loads(line)
    except json.JSONDecodeError:
        continue
    if obj.get("struct_type") == "snapshot":
        continue
    raw_path = obj.get("path")
    if not isinstance(raw_path, str) or not raw_path:
        continue
    if ".." in raw_path.split("/"):
        continue
    clean_path = posixpath.normpath(raw_path)
    if len(entries) >= 500:
        truncated = True
        break
    entries.append({
        "path": clean_path,
        "type": str(obj.get("type", "file")),
        "size": int(obj.get("size") or 0),
        "mtime": str(obj.get("mtime") or ""),
    })

print(json.dumps({
    "snapshotId": snap_id,
    "entries": entries,
    "truncated": truncated,
}))
PY
    ;;

  local-backups)
    require_argc 0 "$#"
    exec python3 - <<'PY'
import json, os, subprocess
from pathlib import Path

daily_dir = Path("/var/backups/indihub/daily")
items = []
if daily_dir.is_dir() and not daily_dir.is_symlink():
    dirs = sorted(
        [d for d in daily_dir.iterdir() if d.is_dir() and not d.is_symlink()],
        key=lambda d: d.name,
        reverse=True,
    )
    for d in dirs[:20]:
        total_bytes = 0
        files = []
        for root, _, filenames in os.walk(d, followlinks=False):
            for fn in sorted(filenames):
                fp = Path(root) / fn
                if fp.is_symlink():
                    continue
                try:
                    sz = fp.stat().st_size
                except OSError:
                    sz = 0
                total_bytes += sz
                rel = str(fp.relative_to(d)).replace("\\", "/")
                files.append({"path": rel, "sizeBytes": sz})
        checksum_valid = None
        sums_file = d / "postgres" / "SHA256SUMS"
        if sums_file.is_file() and not sums_file.is_symlink():
            chk = subprocess.run(
                ["sha256sum", "-c", "--status", "SHA256SUMS"],
                cwd=str(d / "postgres"),
                capture_output=True,
                text=True,
                timeout=15,
            )
            checksum_valid = (chk.returncode == 0)
        items.append({
            "name": d.name,
            "totalBytes": total_bytes,
            "fileCount": len(files),
            "checksumValid": checksum_valid,
            "files": files[:60],
        })
print(json.dumps({"dailyDir": str(daily_dir), "backups": items}))
PY
    ;;

  backup-run)
    require_argc 0 "$#"
    exec python3 - <<'PY'
import json, subprocess

state = subprocess.run(
    ["systemctl", "show", "-p", "ActiveState", "--value", "indihub-backup.service"],
    capture_output=True,
    text=True,
).stdout.strip()

if state == "activating":
    print(json.dumps({"started": False, "alreadyRunning": True, "unit": "indihub-backup.service"}))
    raise SystemExit(0)

res = subprocess.run(
    ["systemctl", "start", "--no-block", "indihub-backup.service"],
    capture_output=True,
    text=True,
)
if res.returncode != 0:
    raise SystemExit((res.stderr or res.stdout or "Failed to trigger backup").strip())

print(json.dumps({"started": True, "alreadyRunning": False, "unit": "indihub-backup.service"}))
PY
    ;;

  restore-test)
    require_argc 0 "$#"
    exec python3 - <<'PY'
import json, subprocess

state = subprocess.run(
    ["systemctl", "show", "-p", "ActiveState", "--value", "indihub-restore-test.service"],
    capture_output=True,
    text=True,
).stdout.strip()

if state == "activating":
    print(json.dumps({"started": False, "alreadyRunning": True, "unit": "indihub-restore-test.service"}))
    raise SystemExit(0)

res = subprocess.run(
    ["systemctl", "start", "--no-block", "indihub-restore-test.service"],
    capture_output=True,
    text=True,
)
if res.returncode != 0:
    raise SystemExit((res.stderr or res.stdout or "Failed to trigger restore test").strip())

print(json.dumps({"started": True, "alreadyRunning": False, "unit": "indihub-restore-test.service"}))
PY
    ;;

  backup-logs)
    require_argc 0 "$#"
    exec journalctl -u indihub-backup.service -n 120 --no-pager -o short-iso
    ;;

  restore-logs)
    require_argc 0 "$#"
    exec journalctl -u indihub-restore-test.service -n 120 --no-pager -o short-iso
    ;;

  security-summary)
    require_argc 0 "$#"
    exec python3 - <<'PY'
import datetime, glob, json, os, subprocess
from pathlib import Path

def read_tail(path, max_lines=200, max_bytes=262144):
    try:
        with open(path, "rb") as f:
            f.seek(0, os.SEEK_END)
            size = f.tell()
            offset = max(0, size - max_bytes)
            f.seek(offset, os.SEEK_SET)
            chunk = f.read().decode("utf-8", errors="replace")
        lines = chunk.splitlines()
        if offset > 0 and lines:
            lines = lines[1:]
        return lines[-max_lines:]
    except OSError:
        return []

def read_all(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as f:
            return f.read()
    except OSError:
        return ""

def svc_state(unit):
    p = subprocess.run(["systemctl", "is-active", unit], capture_output=True, text=True)
    return p.stdout.strip() or "unknown"

csf_active = svc_state("csf.service")
lfd_active = svc_state("lfd.service")
csf_deny_raw = read_all("/etc/csf/csf.deny")
lfd_lines = read_tail("/var/log/lfd.log", 160)
auth_lines = read_tail("/var/log/auth.log", 400)

ss_proc = subprocess.run(["ss", "-tlnp"], capture_output=True, text=True)
ss_output = ss_proc.stdout if ss_proc.returncode == 0 else ""

ssl_certs = []
for cert_path in sorted(glob.glob("/etc/letsencrypt/live/*/cert.pem")):
    domain_dir = Path(cert_path).parent.name
    p = subprocess.run(
        ["openssl", "x509", "-in", cert_path, "-enddate", "-subject", "-issuer", "-noout"],
        capture_output=True,
        text=True,
    )
    if p.returncode != 0:
        continue
    not_after = ""
    days_left = None
    issuer = ""
    for ln in p.stdout.splitlines():
        if ln.startswith("notAfter="):
            not_after = ln.split("=", 1)[1].strip()
            try:
                dt = datetime.datetime.strptime(not_after, "%b %d %H:%M:%S %Y %Z").replace(tzinfo=datetime.timezone.utc)
                days_left = round((dt - datetime.datetime.now(datetime.timezone.utc)).total_seconds() / 86400, 1)
            except Exception:
                days_left = None
        elif ln.startswith("issuer="):
            issuer = ln.split("=", 1)[1].strip()
    ssl_certs.append({
        "domain": domain_dir,
        "expiresAt": not_after,
        "daysRemaining": days_left,
        "issuer": issuer,
    })

pending_total = 0
pending_security = 0
updates_sample = []
try:
    apt_p = subprocess.run(
        ["apt-get", "-s", "upgrade"],
        capture_output=True,
        text=True,
        timeout=20,
    )
    if apt_p.returncode == 0:
        for ln in apt_p.stdout.splitlines():
            if ln.startswith("Inst "):
                pending_total += 1
                is_sec = ("security" in ln.lower())
                if is_sec:
                    pending_security += 1
                if len(updates_sample) < 30:
                    parts = ln.split()
                    pkg = parts[1] if len(parts) > 1 else ln
                    updates_sample.append({"package": pkg, "security": is_sec})
except Exception:
    pass

print(json.dumps({
    "csfActive": csf_active,
    "lfdActive": lfd_active,
    "csfDenyRaw": csf_deny_raw,
    "lfdLines": lfd_lines,
    "authLines": auth_lines,
    "ssOutput": ss_output,
    "sslCerts": ssl_certs,
    "updates": {
        "pendingTotal": pending_total,
        "pendingSecurity": pending_security,
        "unattendedActive": svc_state("unattended-upgrades.service") == "active",
        "sample": updates_sample,
    },
}))
PY
    ;;

  csf-deny)
    if [[ "$#" -lt 1 || "$#" -gt 2 ]]; then
      echo "Usage: csf-deny <ip-or-cidr> [comment]" >&2
      exit 2
    fi
    RAW_IP="${1:-}"
    RAW_COMMENT="${2:-Blocked from DevOps Portal}"
    exec python3 - "$RAW_IP" "$RAW_COMMENT" <<'PY'
import ipaddress, json, re, subprocess, sys

raw_ip = sys.argv[1].strip()
raw_comment = sys.argv[2].strip() or "Blocked from DevOps Portal"

def is_forbidden_v4_cgnat(net_or_ip):
    cgnat = ipaddress.ip_network("100.64.0.0/10")
    if isinstance(net_or_ip, ipaddress.IPv4Network):
        return net_or_ip.overlaps(cgnat)
    if isinstance(net_or_ip, ipaddress.IPv4Address):
        return net_or_ip in cgnat
    return False

try:
    if "/" in raw_ip:
        net = ipaddress.ip_network(raw_ip, strict=False)
        if (
            net.prefixlen < 8
            or net.is_private
            or net.is_loopback
            or net.is_reserved
            or net.is_multicast
            or net.is_link_local
            or net.is_unspecified
            or is_forbidden_v4_cgnat(net)
            or str(net).lower().startswith("::ffff:")
        ):
            print("Refusing to block broad, private, loopback, CGNAT, or reserved CIDR", file=sys.stderr)
            raise SystemExit(2)
        target = str(net)
    else:
        addr = ipaddress.ip_address(raw_ip)
        if (
            addr.is_private
            or addr.is_loopback
            or addr.is_reserved
            or addr.is_multicast
            or addr.is_link_local
            or addr.is_unspecified
            or is_forbidden_v4_cgnat(addr)
            or getattr(addr, "ipv4_mapped", None) is not None
        ):
            print("Refusing to block private/loopback/CGNAT/reserved IP", file=sys.stderr)
            raise SystemExit(2)
        target = str(addr)
except ValueError:
    print("Invalid IP or CIDR", file=sys.stderr)
    raise SystemExit(2)

safe_comment = re.sub(r"[^a-zA-Z0-9 _.:-]", "", raw_comment)[:80].strip() or "Blocked from DevOps Portal"
p = subprocess.run(["csf", "-d", target, safe_comment], capture_output=True, text=True, timeout=20)
if p.returncode != 0:
    print((p.stderr or p.stdout or "csf -d failed").strip(), file=sys.stderr)
    raise SystemExit(1)

print(json.dumps({"blocked": True, "ip": target, "comment": safe_comment, "output": (p.stdout or "").strip()[:300]}))
PY
    ;;

  csf-unblock)
    require_argc 1 "$#"
    RAW_IP="${1:-}"
    exec python3 - "$RAW_IP" <<'PY'
import ipaddress, json, subprocess, sys

raw_ip = sys.argv[1].strip()
try:
    if "/" in raw_ip:
        target = str(ipaddress.ip_network(raw_ip, strict=False))
    else:
        target = str(ipaddress.ip_address(raw_ip))
except ValueError:
    print("Invalid IP or CIDR", file=sys.stderr)
    raise SystemExit(2)

p = subprocess.run(["csf", "-dr", target], capture_output=True, text=True, timeout=20)
if p.returncode != 0:
    print((p.stderr or p.stdout or "csf -dr failed").strip(), file=sys.stderr)
    raise SystemExit(1)

print(json.dumps({"unblocked": True, "ip": target, "output": (p.stdout or "").strip()[:300]}))
PY
    ;;

  *)
    echo "Unknown subcommand: $CMD" >&2
    exit 2
    ;;
esac
