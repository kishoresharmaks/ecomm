# 1HandIndia Backup & Disaster Recovery Runbook

**Project:** 1HandIndia Multi-Vendor Ecommerce Marketplace (Website + Customer, Seller & Delivery Mobile Apps)  
**Host:** `indihub-vps` (`62.72.43.30`)  
**Engine:** `restic` (AES-256 encrypted, deduplicated, compressed) -> Private **Cloudflare R2** (`indihub-vps-backups`, `APAC`)  
**Last updated:** 2026-12-09

---

## 1. Architecture & Schedule Overview

Because the Website and all 3 Mobile Apps (`mobile-customer`, `mobile-seller`, `mobile-delivery`) share the production backend (`api.1handindia.com`), PostgreSQL, Redis, and storage configuration are the authoritative state for every channel.

| Component | Script / Service | Schedule (`Asia/Kolkata`) | Retention |
| :--- | :--- | :--- | :--- |
| **Daily Encrypted Backup** | `/usr/local/sbin/indihub-backup` (`indihub-backup.timer`) | Daily at **02:15 AM IST** (`21:45 CET`) | **R2:** `7 daily / 4 weekly / 6 monthly` (`--prune`)<br>**Local VPS:** Latest **2** daily directories |
| **Monthly Restore Drill** | `/usr/local/sbin/indihub-restore-test` (`indihub-restore-test.timer`) | **1st of each month at 03:15 AM IST** | Restores into disposable scratch DBs (`indihub_restore_test`, `indihub_staging_restore_test`), checks row/table counts, then drops them |
| **Backup Metrics & Alerts** | `indihub-node-exporter` (`--collector.textfile.directory=/textfile`) -> Prometheus -> Grafana | Evaluated every **1m** | Alerts `vsgroupstn@gmail.com` & `krishkishoreks@gmail.com` on failure or >26h staleness |

### Repository & Host Paths

- Repo scripts & systemd units: [deploy/backup/](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/backup/)
  - `deploy/backup/indihub-backup.sh` -> `/usr/local/sbin/indihub-backup`
  - `deploy/backup/indihub-restore-test.sh` -> `/usr/local/sbin/indihub-restore-test`
  - `deploy/backup/indihub-backup-set-r2.sh` -> `/usr/local/sbin/indihub-backup-set-r2`
  - `deploy/backup/install-backup.sh` (idempotent root installer)
  - `deploy/backup/systemd/indihub-{backup,restore-test}.{service,timer}`
- Host credentials file (`root:root`, `chmod 600`, **never committed to Git**): `/etc/indihub/backup.env`
- Local staging/cache directories (`root:root`, `chmod 700`): `/var/backups/indihub/daily/<YYYY-MM-DD_HHMMSSZ>/`
- Prometheus textfile metrics (`chmod 644`): `/var/www/indihub/shared/monitoring/textfile/indihub_backup.prom` and `indihub_restore_test.prom`

> [!CAUTION]
> Keep an offline copy of `/etc/indihub/backup.env` (`RESTIC_PASSWORD` + R2 Access Key ID + R2 Secret Access Key) in a password manager. Without `RESTIC_PASSWORD`, snapshots inside Cloudflare R2 are cryptographically unrecoverable.

---

## 2. What Each Backup Captures

1. **PostgreSQL 16.15 (`127.0.0.1:5432`, bypassing PgBouncer):**
   - `postgres/globals.sql` (`pg_dumpall --globals-only`)
   - `postgres/indihub.dump` (`pg_dump -Fc --no-owner --no-acl`)
   - `postgres/indihub_staging.dump` (`pg_dump -Fc --no-owner --no-acl`)
   - `postgres/SHA256SUMS`
2. **Application & Mobile Credentials / Local Fallback Media:**
   - `/var/www/indihub/.env*` (includes `.env.production`: Clerk, Razorpay, DB, Redis, Admin secrets)
   - `/var/www/indihub/shared/monitoring/.env.monitoring`
   - Any Firebase Admin SDK JSON or Android keystores present under `/var/www/indihub/apps/`
   - `/var/www/indihub/storage` and `/var/www/indihub/apps/api/storage` *(primary product images/documents are already stored on ImageKit & AWS S3 `ap-south-1`)*
3. **Runtime & Infrastructure State:**
   - Redis snapshot (`/var/www/indihub/shared/redis-data`, after triggering `BGSAVE`)
   - Hot crash-consistent SQLite backup of Grafana DB (`grafana/grafana.db` via Python `sqlite3.Connection.backup()`)
   - Portainer CE volume (`portainer/`)
   - `/etc/nginx`, `/etc/letsencrypt`, `/etc/cloudflared`, `/etc/csf`

*(Ephemeral Prometheus TSDB and Loki log chunks are intentionally excluded to keep snapshots compact; logs/metrics already auto-prune locally on their 14d/15d retention schedules.)*

---

## 3. Listing & Inspecting Snapshots

- **List local fast-access dumps (latest 2 days):**
  ```bash
  sudo ls -lt /var/backups/indihub/daily/
  ```
- **List encrypted snapshots in Cloudflare R2:**
  ```bash
  sudo bash -c 'set -a; source /etc/indihub/backup.env; set +a; restic snapshots'
  ```
- **Inspect files inside a snapshot (replace `latest` with a specific snapshot ID such as `84def3c5`):**
  ```bash
  sudo bash -c 'set -a; source /etc/indihub/backup.env; set +a; restic ls latest'
  ```
- **Check timer schedule & logs:**
  ```bash
  systemctl list-timers indihub-backup.timer indihub-restore-test.timer --no-pager
  sudo journalctl -u indihub-backup -n 50 --no-pager
  sudo journalctl -u indihub-restore-test -n 50 --no-pager
  ```

---

## 4. Restore Procedures

### 4.1 Safe Verification Restore Into a Scratch DB (Zero Risk)

Always test a snapshot into a temporary DB before touching a live database.

Run the built-in verifier on the latest local dump:
```bash
sudo /usr/local/sbin/indihub-restore-test
```

Or pull a specific R2 snapshot into a disposable database (`indihub_check`) to inspect records:
```bash
sudo bash -c '
  set -euo pipefail
  set -a; source /etc/indihub/backup.env; set +a
  mkdir -p /tmp/r2-restore
  restic restore latest --target /tmp/r2-restore --include "/var/backups/indihub/daily/*/postgres/*.dump"
  DUMP="$(find /tmp/r2-restore -name indihub_staging.dump | head -n1)"
  sudo -u postgres createdb -p 5432 indihub_check
  sudo -u postgres pg_restore -p 5432 -Fc --no-owner --no-acl -d indihub_check < "$DUMP"
  sudo -u postgres psql -p 5432 indihub_check -c "SELECT COUNT(*) FROM users;"
'
```
Clean up when done:
```bash
sudo -u postgres dropdb -p 5432 indihub_check && sudo rm -rf /tmp/r2-restore
```

---

### 4.2 Restore Live PostgreSQL (`indihub` or `indihub_staging`) on `indihub-vps`

*(Example restores `indihub_staging`. Swap `indihub_staging` -> `indihub` if restoring `indihub`. Confirm which database `.env.production` targets before running.)*

1. **Stop app writers (`api` and `worker`) cleanly:**
   ```bash
   cd /var/www/indihub
   docker compose -f docker-compose.prod.yml --profile green --profile worker stop
   ```
   *(Replace `--profile green` with `--profile blue` if `blue` is the active slot.)*

2. **Obtain the `.dump` file:**
   - **Option A — Local fast copy:** pick `<STAMP>` from `sudo ls -lt /var/backups/indihub/daily/`.
   - **Option B — Pull from an older R2 snapshot:**
     ```bash
     sudo bash -c '
       set -a; source /etc/indihub/backup.env; set +a
       mkdir -p /tmp/r2-restore
       restic restore <SNAPSHOT_ID> --target /tmp/r2-restore --include "/var/backups/indihub/daily/*/postgres"
       find /tmp/r2-restore -name "*.dump"
     '
     ```

3. **Verify SHA-256 checksum, drop/recreate the target database, and restore:**
   ```bash
   sudo bash -c '
     set -euo pipefail
     POSTGRES_DIR="/var/backups/indihub/daily/<STAMP>/postgres"   # or /tmp/r2-restore/var/backups/indihub/daily/<STAMP>/postgres
     DB="indihub_staging"                                         # or indihub
     (cd "$POSTGRES_DIR" && sha256sum -c SHA256SUMS)
     sudo -u postgres psql -p 5432 -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '\''$DB'\'' AND pid <> pg_backend_pid();"
     sudo -u postgres dropdb -p 5432 --if-exists "$DB"
     sudo -u postgres createdb -p 5432 "$DB"
     sudo -u postgres pg_restore -p 5432 -Fc --no-owner --no-acl --exit-on-error -d "$DB" < "$POSTGRES_DIR/${DB}.dump"
   '
   ```

4. **Restart services, clean up any temporary restore folder, and verify health:**
   ```bash
   sudo rm -rf /tmp/r2-restore
   cd /var/www/indihub
   docker compose -f docker-compose.prod.yml --profile green --profile worker up -d
   curl -fsS https://api.1handindia.com/api/health/ready
   ```

---

### 4.3 Restore Local Storage, `.env` Secrets, Redis, Grafana, Portainer, or Configs

Extract the snapshot into `/tmp/r2-restore` (never extract directly to `/` blindly):
```bash
sudo bash -c '
  set -a; source /etc/indihub/backup.env; set +a
  mkdir -p /tmp/r2-restore
  restic restore latest --target /tmp/r2-restore
'
```

Copy back only what is needed with exact permissions:

- **App local uploads:**
  ```bash
  sudo rsync -a /tmp/r2-restore/var/www/indihub/storage/ /var/www/indihub/storage/
  sudo rsync -a /tmp/r2-restore/var/www/indihub/apps/api/storage/ /var/www/indihub/apps/api/storage/
  sudo chown -R 1001:1001 /var/www/indihub/storage /var/www/indihub/apps/api/storage
  sudo chmod 700 /var/www/indihub/storage/private
  ```
- **Secrets (`.env.production`, `.env.monitoring`, mobile Firebase JSON):**
  Located under `/tmp/r2-restore/var/backups/indihub/daily/<STAMP>/secrets/`. Preserve `chmod 600` on `.env*`.
- **Redis state:** stop `indihub-redis`, sync `/tmp/r2-restore/var/www/indihub/shared/redis-data/` back to `/var/www/indihub/shared/redis-data/`, `chown -R 1001:1001`, then start `indihub-redis`.
- **Grafana DB (`grafana.db`):** stop `grafana` (`docker compose -f deploy/monitoring/docker-compose.monitoring.yml stop grafana`), copy `.../grafana/grafana.db` to `/var/www/indihub/shared/monitoring/grafana-data/grafana.db`, `chown 1001:1001`, then start `grafana`.
- **Portainer DB:** stop `portainer`, copy `.../portainer/.` back to `/var/lib/docker/volumes/portainer_data/_data/`, then start `portainer`.
- **Nginx / TLS / Cloudflare Tunnel / CSF:** copy from `/tmp/r2-restore/etc/{nginx,letsencrypt,cloudflared,csf}` and validate (`sudo nginx -t && sudo systemctl reload nginx`).

Always remove the temporary extracted secrets afterwards:
```bash
sudo rm -rf /tmp/r2-restore
```

---

### 4.4 Full Disaster Recovery on a Brand-New VPS

1. Provision Ubuntu 24.04 with `postgresql-16`, `docker.io`, `docker-compose-plugin`, `restic`, `nginx`, `cloudflared`, and clone the repository into `/var/www/indihub`.
2. Export your offline-saved `restic` and R2 credentials:
   ```bash
   export RESTIC_REPOSITORY="s3:https://a08edd6664ac79965b9bf3f99d7dcd2d.r2.cloudflarestorage.com/indihub-vps-backups"
   export RESTIC_PASSWORD="<your-saved-RESTIC_PASSWORD>"
   export AWS_ACCESS_KEY_ID="<your-r2-access-key-id>"
   export AWS_SECRET_ACCESS_KEY="<your-r2-secret-access-key>"
   restic snapshots
   mkdir -p /tmp/r2-restore
   restic restore latest --target /tmp/r2-restore
   ```
3. Restore PostgreSQL roles and databases:
   ```bash
   STAMP="$(basename "$(find /tmp/r2-restore/var/backups/indihub/daily -maxdepth 1 -mindepth 1 | head -n1)")"
   PG_DIR="/tmp/r2-restore/var/backups/indihub/daily/$STAMP/postgres"
   (cd "$PG_DIR" && sha256sum -c SHA256SUMS)
   sudo -u postgres psql -p 5432 -f "$PG_DIR/globals.sql"
   for db in indihub indihub_staging; do
     sudo -u postgres createdb -p 5432 "$db"
     sudo -u postgres pg_restore -p 5432 -Fc --no-owner --no-acl --exit-on-error -d "$db" < "$PG_DIR/${db}.dump"
   done
   ```
4. Restore `.env*`, storage (`chown -R 1001:1001`), Redis, Grafana, Portainer, `/etc/nginx`, `/etc/letsencrypt`, `/etc/cloudflared`, `/etc/csf`.
5. Build/start `docker-compose.prod.yml`, `deploy/monitoring/docker-compose.monitoring.yml`, Nginx, and `cloudflared`.
6. Re-install backup timers (`sudo bash /var/www/indihub/deploy/backup/install-backup.sh`) and remove `/tmp/r2-restore`.

---

## 5. Rotating R2 Keys & Manual Backup Trigger

- **Rotate Cloudflare R2 API token cleanly:**
  ```bash
  sudo /usr/local/sbin/indihub-backup-set-r2
  ```
- **Trigger an immediate on-demand off-site backup (for example before a major schema migration):**
  ```bash
  sudo /usr/local/sbin/indihub-backup
  ```
- **Verify Grafana backup alert status:**
  Check **`https://grafana.1handindia.com`** -> **Alerting -> Alert rules** (`Daily Backup Failed`, `Backup Overdue (> 26 Hours)`, `Monthly pg_restore Verification Failed`).
