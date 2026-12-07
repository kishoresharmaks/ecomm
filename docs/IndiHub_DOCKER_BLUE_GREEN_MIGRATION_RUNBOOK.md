# 1HandIndia Docker Blue/Green Migration & Operations Runbook

**Target VPS:** `vmi3490799` (`62.72.43.30`, `/var/www/indihub`)  
**Scope:** Move `indihub-web`, `indihub-api`, and `indihub-worker` from PM2 into Docker with **zero downtime**, **zero database loss**, and **zero impact to sibling websites** (`earthleaf-web` `3002`, `beeshub-green` `3003`, `ajphoto-store` `3015`, `vs-business` `3010`, `nexus-*` `3020`/`4020`, `nexusflow-*` `3030`/`4030`, `vshire-*` `3012`/`4012`).

---

## 1. Permanent Slot & Port Allocation

| Component | Slot A (`blue`) | Slot B (`green`) | Notes |
| :--- | :---: | :---: | :--- |
| **Web (`indihub-web`)** | `127.0.0.1:3005` | `127.0.0.1:3006` | Bound to `127.0.0.1` only (`network_mode: "host"`) |
| **API (`indihub-api`)** | `127.0.0.1:4001` | `127.0.0.1:4002` | Bound to `127.0.0.1` only (`network_mode: "host"`) |
| **Worker (`indihub-worker`)** | Single instance | Single instance | Calls `http://127.0.0.1:4099` (Nginx loopback upstream) |

- **Reserved / Occupied Ports (Never Use):** `3000`, `3001`, `3002`, `3003`, `3010`, `3012`, `3015`, `3020`, `3030`, `4000`, `4012`, `4020`, `4030`.
- **Why `network_mode: "host"`:** Host PostgreSQL `16.15` (`127.0.0.1:5432`) and PgBouncer (`127.0.0.1:6432`) only listen on `localhost` (`pg_hba.conf` allows `127.0.0.1/32` and `::1/128`). Host networking reaches PostgreSQL/PgBouncer directly with zero DB or CSF firewall changes.

---

## 2. Pre-Migration Overlap & Scheduler Audit

### 2.1 `apps/api` Background Task Audit (Overlap Safety)
A full scan of `apps/api/src` confirms:
- **0** `@Cron`, `@Interval`, `@Timeout`, or `ScheduleModule` jobs.
- **0** `setInterval` background loops.
- **0** `BullMQ` workers/queue consumers (`NotificationQueueService` only instantiates a `Queue` producer when `REDIS_URL` is non-empty, and `REDIS_URL` is empty on this VPS).
- All `setTimeout` usages in `apps/api/src` are short per-request HTTP/DB timeouts (`india-postal-lookup.ts`, `fx-provider.service.ts`, `cms.service.ts`, `storefront.service.ts`, `health.service.ts`, `transient-read-retry.ts`).
- **Conclusion:** Overlapping PM2 `indihub-api` (`4000`) and Docker standby `indihub-api-blue` (`4001`) causes **zero duplicate background execution** — no standby disable flag or leader lock is needed inside `apps/api`.

### 2.2 `apps/worker` Single-Instance Rule
All polling/scheduled tasks live in `apps/worker` (`search-index`, `razorpay-reservation-expiry`, `b2b-erp-outbox`, `b2b-collection`, `b2b-pod-auto-accept`, `b2b-overdue`, `private-upload-cleanup`, `report-export`, `return-pickup-timeout`, `push-campaign`, `shiprocket-booking`, `delivery-routing-batch`, `seller-gst-lifecycle`, `chat-auto-close`, `delivery-assignment-timeout`, `service-quote-expiry`).
- **Rule:** Never run PM2 `indihub-worker` and Docker `indihub-worker` at the same time. Always run `pm2 stop indihub-worker` immediately before `docker compose ... up -d worker`.

---

## 3. Build Strategy: VPS Local Build vs GitHub Actions -> GHCR

| Criteria | Option 1: Build on VPS (`vmi3490799`) | Option 2: Build in GitHub Actions -> Push to GHCR |
| :--- | :--- | :--- |
| **Setup complexity** | Zero external registry setup (`docker-compose.prod.yml` builds directly) | Needs GHCR PAT/deploy token (`read:packages`) on VPS + workflow |
| **VPS CPU / RAM impact** | ~2–3 GB RAM spike during `web` build; mitigated by sequential builds (`api` -> `web` -> `worker`) | Zero build CPU/RAM spike on VPS (VPS only `docker compose pull`) |
| **Build time / cache** | Fast after first build (`overlayfs` + pnpm BuildKit cache) | Clean runner every run unless registry/GHA cache is configured |
| **`NEXT_PUBLIC_*` build args** | Read straight from `/var/www/indihub/.env.production` | Must mirror all non-secret `NEXT_PUBLIC_*` vars into GitHub Actions variables |
| **Recommendation** | **Best starting path** while testing/stabilizing (7.6 GB free RAM easily handles sequential builds) | **Best long-term path** once production stabilizes and you want sub-30s zero-CPU deploys |

### Option 2 Starter Snippet (If Switching to GHCR Later)
`docker-compose.prod.yml` already supports `INDIHUB_IMAGE_REGISTRY`, `INDIHUB_BLUE_TAG`, `INDIHUB_GREEN_TAG`, and `INDIHUB_WORKER_TAG`. To deploy from GHCR:
1. Build & push `ghcr.io/kishoresharmaks/indihub-{api,web,worker}:<sha>` in GitHub Actions (passing public `NEXT_PUBLIC_*` vars as `build-args`).
2. On VPS: `echo "<GHCR_READ_TOKEN>" | docker login ghcr.io -u kishoresharmaks --password-stdin`.
3. Deploy via:
   ```bash
   INDIHUB_IMAGE_REGISTRY="ghcr.io/kishoresharmaks/" \
   INDIHUB_BLUE_TAG="sha-<COMMIT>" \
   INDIHUB_GREEN_TAG="sha-<COMMIT>" \
   INDIHUB_WORKER_TAG="sha-<COMMIT>" \
   bash scripts/deploy/deploy-blue-green.sh --pull --with-worker
   ```

---

## 4. Required `.env.production` Additions Before Phase C

Add these to `/var/www/indihub/.env.production` before building `web`:

```env
# Host-only loopback binding inside network_mode: host
API_HOST="127.0.0.1"
WEB_HOST="127.0.0.1"

# Worker internal API route (Nginx 127.0.0.1:4099 forwards to active blue/green API slot)
WORKER_INTERNAL_API_URL="http://127.0.0.1:4099"

# Fixed Server Actions encryption key shared across Blue and Green slots (build + runtime).
# Passed via BuildKit secret at build time and env_file at runtime (never in Dockerfile ARG/ENV).
# Generate once: openssl rand -base64 32
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="REPLACE_WITH_32_BYTE_BASE64_KEY"

# Leave NEXT_DEPLOYMENT_ID unset in .env.production!
# scripts/deploy/deploy-blue-green.sh sets NEXT_DEPLOYMENT_ID="<git-sha>-<slot>" per build
# so Blue and Green always have distinct git-SHA deployment IDs.
```

---

## 5. Timestamped Pre-Edit Backups & Phase B Pre-Flight (Run First on VPS)

```bash
# 1. Verify free RAM (>= 4000 MB recommended before building web) and disk (>= 15 GB free)
free -m
df -h / /var

# 2. Verify all Blue/Green + Worker Loopback ports are free (expect empty output)
sudo ss -tlnp | grep -E ":(3005|3006|4001|4002|4099)\b" || echo "All target ports (3005, 3006, 4001, 4002, 4099) are free."

# 3. Backup active Nginx vhost and PM2 dump BEFORE any edit
BACKUP_TS="$(date +%Y%m%d_%H%M%S)"
mkdir -p /home/indihub/backups/pre-docker-$BACKUP_TS

sudo cp /etc/nginx/sites-available/indihub.conf "/home/indihub/backups/pre-docker-$BACKUP_TS/indihub.conf.bak"
pm2 save
cp /home/indihub/.pm2/dump.pm2 "/home/indihub/backups/pre-docker-$BACKUP_TS/dump.pm2.bak"

ls -lh "/home/indihub/backups/pre-docker-$BACKUP_TS/"
```

---

## 6. First-Time PM2 → Docker Cutover Sequence (Zero Downtime)

### Step 1: Grant Docker Access & Pull Repo Updates
```bash
sudo usermod -aG docker indihub
# Open a new SSH session (or run `newgrp docker`) so group membership applies
cd /var/www/indihub
git pull origin main
```

### Step 2: Explicit Prisma Migration Step (Only If Needed — Never Inside Container `CMD`)
```bash
cd /var/www/indihub
set -a && source .env.production && set +a
npx prisma migrate status --schema prisma/schema.prisma
# Run ONLY when you explicitly intend to apply pending migrations:
# npx prisma migrate deploy --schema prisma/schema.prisma
```

### Step 3: Build Slot A (`blue`: Web `3005`, API `4001`) + Worker With Low Priority (`nice` / `ionice`)
```bash
cd /var/www/indihub
set -a && source .env.production && set +a
export NEXT_DEPLOYMENT_ID="$(git rev-parse --short HEAD)-blue"

# Preview exact actions first without touching anything:
bash scripts/deploy/deploy-blue-green.sh --slot blue --with-worker --dry-run

# Or run manual sequential builds with nice + ionice so live PM2 sites keep priority:
nice -n 10 ionice -c2 -n7 docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue build api-blue
nice -n 10 ionice -c2 -n7 docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue build web-blue
nice -n 10 ionice -c2 -n7 docker compose -f docker-compose.prod.yml --env-file .env.production --profile worker build worker
```

### Step 4: Merge Static Assets BEFORE Traffic Cutover
```bash
bash scripts/deploy/sync-static-cache.sh --from-image indihub-web:blue
```

### Step 5: Boot & Healthcheck Slot A (`blue`) Alongside Live PM2
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue up -d --no-deps api-blue
# Wait for healthy API on 4001:
curl -fsSL http://127.0.0.1:4001/api/health

docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue up -d --no-deps web-blue
# Wait for healthy Web on 3005:
curl -fsSL http://127.0.0.1:3005/robots.txt
curl -fsS -I -H "Host: 1handindia.com" -H "X-Forwarded-Proto: https" http://127.0.0.1:3005/ | head -n 10
```

### Step 6: Switch Nginx to Blue/Green Template (`3005`/`4001` + `127.0.0.1:4099`) & Reload
```bash
sudo cp /var/www/indihub/deploy/nginx/indihub-blue-green.conf /etc/nginx/sites-available/indihub.conf
sudo nginx -t && sudo systemctl reload nginx

# Verify live public routes immediately:
curl -fsSL https://api.1handindia.com/api/health
curl -fsS -I https://1handindia.com/ | head -n 10
```

### Step 7: Drain PM2 Connections, Single-Worker Handoff & Clean PM2 Removal
```bash
sleep 20

# Strict single-worker handoff (never two workers simultaneously)
pm2 stop indihub-worker
docker compose -f docker-compose.prod.yml --env-file .env.production --profile worker up -d --no-deps worker
docker compose -f docker-compose.prod.yml --env-file .env.production logs --tail=30 worker

# Remove ONLY the 3 1HandIndia PM2 processes and persist dump.pm2 (all sibling sites remain untouched)
pm2 delete indihub-web indihub-api indihub-worker
pm2 save
pm2 list
```

---

## 7. Future Zero-Downtime Blue/Green Deployments

After initial cutover, every release alternates automatically between `blue` (`3005`/`4001`) and `green` (`3006`/`4002`):

```bash
cd /var/www/indihub
git pull origin main
bash scripts/deploy/deploy-blue-green.sh --with-worker --prune-static-days 7
# Add `--migrate` ONLY when new Prisma migrations must be applied before booting standby.
```

---

## 8. Reboot & Service-Ordering Verification

Ensure Docker starts cleanly on boot **before** Nginx, and PM2 does not try to reclaim `3000`/`4000`:

```bash
# 1. Confirm Docker daemon starts on boot
sudo systemctl enable docker.service containerd.service
sudo systemctl is-enabled docker.service

# 2. Ensure nginx.service starts after docker.service
sudo mkdir -p /etc/systemd/system/nginx.service.d
cat <<'EOF' | sudo tee /etc/systemd/system/nginx.service.d/after-docker.conf
[Unit]
After=network-online.target docker.service
Wants=docker.service
EOF
sudo systemctl daemon-reload
```

**Planned Maintenance Reboot Test (Verify Once Before Launch):**
```bash
sudo reboot
# After SSH reconnects:
docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
pm2 list                      # Confirm NO indihub-* apps in PM2 and all sibling sites online
sudo systemctl status nginx --no-pager | head -n 12
curl -fsSL https://api.1handindia.com/api/health
curl -fsS -I https://1handindia.com/ | head -n 10
```

---

## 9. Rollback Procedures

### A. Instant Rollback From Docker Back to PM2 (`3000`/`4000`)
```bash
# 1. Restore pre-migration Nginx config and reload
sudo cp /home/indihub/backups/pre-docker-<TIMESTAMP>/indihub.conf.bak /etc/nginx/sites-available/indihub.conf
sudo nginx -t && sudo systemctl reload nginx

# 2. Stop Docker worker first, then restore PM2 1HandIndia processes
cd /var/www/indihub
docker compose -f docker-compose.prod.yml --env-file .env.production --profile worker stop worker || true
pm2 resurrect /home/indihub/.pm2/dump.pm2.bak || pm2 start /var/www/indihub/ecosystem.config.js --only indihub-api,indihub-web,indihub-worker --env production
pm2 save

# 3. Stop standby Docker web/api containers
docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue --profile green down
```

### B. Instant Rollback Between Blue (`3005`/`4001`) and Green (`3006`/`4002`)
If a newly deployed slot misbehaves before cleanup or using its retained image:
```bash
cd /var/www/indihub
bash scripts/deploy/deploy-blue-green.sh --slot blue   # or --slot green
```
Or restore the timestamped Nginx backup in `/home/indihub/backups/deploy/indihub.conf.<TS>.bak`, run `sudo nginx -t && sudo systemctl reload nginx`, and start the previous slot container.
