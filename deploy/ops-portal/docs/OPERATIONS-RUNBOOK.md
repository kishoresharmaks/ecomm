# Operations Runbook — `dev-prod.1handindia.com`

---

## 1. Routine Monitoring & Health Checks

- **Header Connection Indicator**:
  - `LIVE SSE` (emerald): Real-time push stream `/api/events` active (`evt #<seq>`).
  - `RECONNECTING` (amber): Temporary stream interruption; automatic 15s polling fallback is running.
  - `DISCONNECTED (POLL)` (rose): EventSource offline/closed; polling fallback continues every 15s.
  - `STALE DATA` (amber badge + banner): Last probe cycle is older than `60s`. Check `indihub-ops.service` if timestamps freeze.
- **Collection Intervals**:
  - `15s`: HTTP/HTTPS/SSL/TCP probes, host CPU/RAM/disk/uptime, Docker containers, systemd units, Prometheus alerts & backup `.prom` textfiles.
  - `30s`: Privileged host security summary (`csf.deny`, `lfd.log`, `auth.log`, `ss -tlnp`, Let's Encrypt cert expiry, `apt` security updates).
  - `5m`: R2 encrypted snapshot index (`restic snapshots` + `restic stats`), local `/var/backups/indihub/daily` `SHA256SUMS` check, and backup/restore journal tails.
- **Shortcuts**: Press `Cmd+K` / `Ctrl+K` to jump across any of the 6 tabs, force R2/security refresh, or switch Obsidian Dark / Light theme.

---

## 2. Standard Procedures

### Firewall Blocking / Unblocking (Security & CSF Tab)
1. Review offending IPs in **Recent SSH Brute-Force Offenders** or enter a public IPv4/IPv6/CIDR (`>= /8`) + reason comment.
2. Click **Add Permanent CSF Deny Rule** (or **Block in CSF**), verify **Action** and **Target** inside the confirmation modal, and confirm.
3. Verify the entry appears in **CSF Blocked IPs** and in the **Operator Audit Trail** with status `CHAIN VERIFIED`.
4. To remove an entry, click **Unblock** and confirm.

### Container Restart & Log Triage (Containers & Tools / Live Logs Tabs)
1. Click **Logs** on any allowlisted container (`indihub-api-*`, `indihub-web-*`, `indihub-worker`, monitoring containers, `portainer`) to inspect recent streams. If Loki (`127.0.0.1:3100`) is offline, **Auto** mode falls back directly to Docker socket logs cleanly.
2. Only click **Restart** after reviewing logs; confirm target container inside the modal. Overlapping concurrent restarts on the same container return `409 Conflict`.

### On-Demand R2 Backups & Scratch Restore Drill (R2 Backups Tab)
1. Click **Run R2 Backup Now** before major production changes; confirm in modal. While `running backup` is active, duplicate triggers are disabled UI-side and blocked (`409`) server-side.
2. Click **Run pg_restore Drill** to validate PostgreSQL dump restorability safely into disposable scratch DBs (`indihub_restore_test`, `indihub_staging_restore_test`).
3. Click any R2 snapshot ID to verify backed-up file paths (`restic ls` read-only metadata).

---

## 3. Audit Log Maintenance & Tamper Investigation

- Audit records live in `/var/www/indihub/shared/ops-portal/audit.jsonl` (`0600 indihub:indihub`).
- Active log automatically rotates inside Node at `2 MiB` (`audit.1.jsonl` through `audit.5.jsonl`), preserving hash-chain linkage across rotation boundaries.
- If the Audit Trail badge displays **`CORRUPTED LINES: N`** (`degraded`) or **`AUDIT CHAIN WARNING`** (`tampered`):
  1. Preserve `/var/www/indihub/shared/ops-portal/audit*.jsonl` immediately (`cp -a` to secure quarantine).
  2. Inspect host logins (`/var/log/auth.log`, `last -a`) and systemd journals (`journalctl -u indihub-ops.service`).
  3. Compare against prior nightly R2 encrypted snapshots (`restic ls`).
