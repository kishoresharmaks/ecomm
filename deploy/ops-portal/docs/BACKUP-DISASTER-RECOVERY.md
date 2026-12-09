# Backup & Disaster Recovery Operations

**Portal Module:** `R2 Backups` ([BackupsTab.tsx](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/ops-portal/src/components/BackupsTab.tsx))  
**Host Backup Engine:** `restic` (AES-256 encrypted, deduplicated) -> Cloudflare R2 (`indihub-vps-backups`, APAC)  
**Detailed CLI Runbook:** [docs/IndiHub_BACKUP_AND_RESTORE_RUNBOOK.md](file:///e:/PROJECT%20WORKS/Clients/ecomm/docs/IndiHub_BACKUP_AND_RESTORE_RUNBOOK.md)

---

## 1. Recovery Objectives (RPO & RTO Assumptions)

| Scope | Recovery Point Objective (RPO) | Target Recovery Time Objective (RTO) | Mechanism |
| :--- | :--- | :--- | :--- |
| **PostgreSQL (`indihub`, `indihub_staging`)** | `<= 24 hours` (scheduled daily `02:15 AM IST`; lower if manual backup run before deploys) | `15 – 30 minutes` from local `/var/backups/indihub/daily`; `30 – 60 minutes` from Cloudflare R2 | `pg_dump -Fc` + `globals.sql` + `SHA256SUMS` + R2 `restic` snapshot |
| **Host Configs, Secrets & Monitoring DB** | `<= 24 hours` | `15 – 45 minutes` | Daily capture of `/etc/nginx`, `/etc/letsencrypt`, `/etc/cloudflared`, `/etc/csf`, `.env*`, Grafana SQLite hot backup |
| **Ops Audit Trail (`/var/www/indihub/shared/ops-portal`)** | `<= 24 hours` (with scheduled R2 sync) | `< 10 minutes` | Chained `audit*.jsonl` files synced off-site per Audit Backup Policy |

---

## 2. Safeguards Implemented in Ops Portal

1. **Zero Secret Exposure**:
   - `r2-snapshots` and `r2-ls` read `/etc/indihub/backup.env` inside root-only `/usr/local/sbin/indihub-ops-exec` (`chmod 750`).
   - Credentials (`RESTIC_PASSWORD`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) never enter Node.js memory, SSE streams, or browser bundles.
   - `r2-ls` returns file paths, types, sizes, and mtimes only (up to 500 entries). File download/decryption over HTTP is disabled.
2. **Encryption Key Separation**:
   - Encryption keys stay on-host inside `/etc/indihub/backup.env` (`root:root`, `0600`) and must be stored offline by operators (password manager / hardware vault), never inside the R2 bucket `indihub-vps-backups` or Git repository.
3. **No Overlapping Backup/Restore Jobs**:
   - Backend enforces in-flight `409 Conflict` lock on `backups:run` and `backups:restore-test`.
   - `indihub-ops-exec` inspects `systemctl show -p ActiveState indihub-backup.service` (`activating` check), and underlying scripts (`indihub-backup.sh`, `indihub-restore-test.sh`) enforce kernel `flock` locks (`/run/indihub-backup.lock`, `/run/indihub-restore-test.lock`).
4. **Checksum & Restore Verification**:
   - `local-backups` skips symlinks and runs `sha256sum -c --status SHA256SUMS` inside each daily staging dump directory so integrity status (`SHA256 OK` / `CHECKSUM FAIL`) renders cleanly in the UI.
   - Automated `indihub-restore-test.service` restores only into disposable scratch databases (`indihub_restore_test`, `indihub_staging_restore_test`), reports table/user counts to `indihub_restore_test.prom`, and drops scratch databases immediately on exit.
5. **No Automatic Production Restore**:
   - The Ops Portal deliberately omits any one-click overwrite of `indihub` or `indihub_staging`.

---

## 3. Production Database Restore Approval Checklist (Manual SSH Only)

Before running any restore command capable of overwriting live production data:

1. **Explicit Human Approval**: Obtain incident-lead / owner approval naming target snapshot ID and target database.
2. **Mandatory Pre-Restore Checkpoint**: Create a fresh safety snapshot of current state before overwriting:
   ```bash
   sudo /usr/local/sbin/indihub-backup
   ```
3. **Verify Target Dump in Scratch DB First**:
   ```bash
   sudo /usr/local/sbin/indihub-restore-test
   ```
4. **Execute Controlled Restore via SSH** following Section 4 of [docs/IndiHub_BACKUP_AND_RESTORE_RUNBOOK.md](file:///e:/PROJECT%20WORKS/Clients/ecomm/docs/IndiHub_BACKUP_AND_RESTORE_RUNBOOK.md) (stop app workers/API containers -> terminate connections -> `pg_restore` -> restart API/workers -> verify `/api/health/ready`).
5. **Audit Trail Synchronization (Off-Site Strategy)**:
   Ensure `/var/www/indihub/shared/ops-portal` is included in your off-site `restic` backup paths or synced nightly using:
   ```bash
   sudo bash -c 'set -a && source /etc/indihub/backup.env && set +a && restic backup --host indihub-vps --tag ops-audit /var/www/indihub/shared/ops-portal'
   ```
