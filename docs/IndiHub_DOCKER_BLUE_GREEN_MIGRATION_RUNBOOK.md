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

## 4. Required `.env.production` Additions & Database Parity Before Phase C

Add these to `/var/www/indihub/.env.production` before building `web`:

```env
# Host-only loopback binding inside network_mode: host
API_HOST="127.0.0.1"
# Next.js 16 + @clerk/nextjs matches internal middleware initURL against localhost;
# Compose enforces NODE_OPTIONS="--dns-result-order=ipv4first" so it binds 127.0.0.1 IPv4 only.
WEB_HOST="localhost"

# Worker internal API route (Nginx 127.0.0.1:4099 forwards to active blue/green API slot)
WORKER_INTERNAL_API_URL="http://127.0.0.1:4099"

# BuildKit network mode on CSF-protected VPS hosts (where DOCKER = "0" in csf.conf blocks bridge DNS)
DOCKER_BUILD_NETWORK="host"

# Fixed Server Actions encryption key shared across Blue and Green slots (build + runtime).
# Passed via BuildKit secret at build time and env_file at runtime (never in Dockerfile ARG/ENV).
# Generate once: openssl rand -base64 32
NEXT_SERVER_ACTIONS_ENCRYPTION_KEY="REPLACE_WITH_32_BYTE_BASE64_KEY"

# Leave NEXT_DEPLOYMENT_ID unset in .env.production!
# scripts/deploy/deploy-blue-green.sh sets NEXT_DEPLOYMENT_ID="<git-sha>-<slot>" per build
# so Blue and Green always have distinct git-SHA deployment IDs.
```

### 4.1 Database Target & PM2 Parity Confirmation

- On the VPS (`/var/www/indihub`), `.env` and `.env.production` both point `DATABASE_URL` to `127.0.0.1:5432/indihub_staging` (`DATABASE_READ_URL` and `DATABASE_DIRECT_URL` are unset/empty).
- `docker-compose.prod.yml` loads `.env.production` via `env_file` (with `network_mode: "host"`) and never overrides `DATABASE_URL`. Docker `api-blue`, `api-green`, `web-blue`, `web-green`, and `worker` therefore connect to the **exact same `127.0.0.1:5432/indihub_staging` database** as PM2.

### 4.2 Expected Auth & Middleware Behavior Change at Cutover (PM2 -> Docker)

- **Under PM2 (`indihub-web` on `:3000`):** `ecosystem.config.js` launches `next start --port 3000` from `cwd: /var/www/indihub/apps/web` (no `.env*` file inside `apps/web/`, and `CLERK_SECRET_KEY` / `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` are empty in `/proc/<pid>/environ`). As a result, runtime `clerkConfigured` in `apps/web/src/proxy.ts` and `apps/web/src/app/(seller)/seller/layout.tsx` evaluates false on `:3000`: responses omit `x-clerk-auth-*` / `x-middleware-rewrite` headers, and unauthenticated `GET /seller/orders` returns `200` with the client-side Seller Hub shell (guarded in the browser using build-inlined `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`).
- **Under Docker (`web-blue` on `:3005` / `web-green` on `:3006`):** Compose injects `.env.production` via `env_file`, so both `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` are populated at runtime (`clerkConfigured = true`). At cutover, Nginx routing traffic to Docker introduces an **intentional server-side auth & middleware behavior change**:
  - `apps/web/src/proxy.ts` runs `clerkMiddleware` on matched requests (`x-clerk-auth-status` / `x-clerk-auth-reason` / `x-middleware-rewrite` headers are emitted).
  - `SellerRouteLayout` evaluates `await auth()` server-side on protected seller routes (such as `/seller/orders`) and returns HTTP `307` → `/seller/sign-in?redirect_url=...` when unauthenticated (public routes `/seller`, `/seller/sign-in`, `/seller/sign-up`, `/seller/choose-plan`, and impersonation cookie sessions remain accessible).
  - `/admin` and `/account` keep `200` SSR shells guarded client-side by `AdminPortalShell` and `AccountShell`/`CustomerAuthNotice` plus backend API auth.
- **Mandatory Rollback Trigger:** Because server-side Clerk enforcement turns on for the first time at Nginx cutover, **any sign-in loop or unexpected redirect on a logged-in route** (customer account/orders, seller `/seller/orders`, or admin) after Nginx reload is an immediate stop-and-rollback trigger — **roll back Nginx at once** using Section 9 (`A-1`).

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

### Step 2: Confirm DB Target Parity & Explicit Prisma Migration Check (Never Inside Container `CMD`)
```bash
cd /var/www/indihub
readlink -f .env
set -a && source .env.production && set +a
node -e 'const u = new URL(process.env.DATABASE_URL); console.log("PM2 / .env.production DB target:", u.hostname + ":" + (u.port || "5432") + u.pathname);'
npx prisma migrate status --schema prisma/schema.prisma
# Run ONLY after taking a `pg_dump -Fc` backup and when explicitly approved to apply pending migrations:
# LATEST_BACKUP_DIR="$(ls -dt /home/indihub/backups/pre-docker-* | head -n 1)"
# pg_dump -Fc "${DATABASE_URL%%\?*}" -f "$LATEST_BACKUP_DIR/indihub_staging.dump"
# ls -lh "$LATEST_BACKUP_DIR/indihub_staging.dump"
# npx prisma migrate deploy --schema prisma/schema.prisma
# npx prisma migrate status --schema prisma/schema.prisma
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

### Step 5: Boot & Healthcheck Slot A (`blue`) + Storage & DB Parity Checks Alongside Live PM2
```bash
docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue up -d --no-deps api-blue
# Wait for healthy API on 4001:
curl -fsSL http://127.0.0.1:4001/api/health

# Verify uid 1001 can read/write all mounted storage directories inside indihub-api-blue:
docker exec indihub-api-blue sh -lc '
  id &&
  ls -ld /app/storage /app/storage/private /app/apps/api/storage &&
  for d in /app/storage /app/storage/private /app/apps/api/storage; do
    f="$d/.rw-probe-$$"
    printf "rw-ok\n" > "$f" && grep -qx "rw-ok" "$f" && rm -f "$f" && echo "PASS rw uid=1001: $d"
  done
'

# Confirm Docker api-blue points to the exact same DATABASE_URL target as PM2 (no secret printed):
docker exec indihub-api-blue node -e 'const u = new URL(process.env.DATABASE_URL); console.log("api-blue DATABASE_URL target:", u.hostname + ":" + (u.port || "5432") + u.pathname);'

docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue up -d --no-deps web-blue
# Wait for healthy Web on 3005 (both /robots.txt AND proxied storefront routes returning HTTP 200) and verify IPv4-only 127.0.0.1:3005 bind:
curl -fsSL http://127.0.0.1:3005/robots.txt
test "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: 1handindia.com' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3005/)" = "200"
test "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: 1handindia.com' -H 'X-Forwarded-Proto: https' http://127.0.0.1:3005/about)" = "200"
curl -fsS -I -H "Host: 1handindia.com" -H "X-Forwarded-Proto: https" http://127.0.0.1:3005/ | head -n 10
sudo ss -tlnp | grep -E ":(3005|4001)\b"   # Expect 127.0.0.1:3005 and 127.0.0.1:4001 only (not ::1, not 0.0.0.0)
```

### Step 6: Diff & Surgically Patch Live `/etc/nginx/sites-available/indihub.conf` (`3005`/`4001` + `127.0.0.1:4099`)

Do **not** overwrite `/etc/nginx/sites-available/indihub.conf` blindly with `cp`. First inspect the exact diff between live Nginx config and [deploy/nginx/indihub-blue-green.conf](../deploy/nginx/indihub-blue-green.conf):

| Section | Live `/etc/nginx/sites-available/indihub.conf` vs `deploy/nginx/indihub-blue-green.conf` |
| :--- | :--- |
| **SSL / Certbot** | **Identical** (`listen [::]:443 ssl ipv6only=on;`, `listen 443 ssl;`, `1handindia.com-0001` & `api.1handindia.com` Certbot certs, `options-ssl-nginx.conf`, `ssl-dhparams.pem`, port `80` `301` redirect blocks). |
| **Real-IP / Proxy Headers** | **Identical** on public `location /` blocks (`Upgrade`, `Connection "upgrade"`, `Host $host`, `X-Real-IP $remote_addr`, `X-Forwarded-For $proxy_add_x_forwarded_for`, `X-Forwarded-Proto $scheme`). Repo adds `proxy_set_header Connection "";` in `@nextjs_static` for upstream `keepalive 64`, plus internal headers on `127.0.0.1:4099` (`Host api.1handindia.com`, `X-Real-IP 127.0.0.1`, `X-Forwarded-For 127.0.0.1`, `X-Forwarded-Proto https`). |
| **Rate Limits** | **Identical** (none defined in vhost file; enforced at Cloudflare WAF + `apps/api` `RequestRateLimiter`). |
| **Headers / Timeouts / Buffers** | **Identical** (`client_max_body_size` `20m`/`50m`, `proxy_buffer_size 16k`, `proxy_buffers 8 16k`, `proxy_busy_buffers_size 32k`, `proxy_read_timeout 120s`, `access_log`/`error_log`, and all 5 `add_header` security/cache directives on `/_next/static/`). |
| **Static Cache (`/_next/static/`)** | `location ^~ /_next/static/` is **identical** (`alias /var/www/indihub/shared/static_cache/_next/static/;`, `expires 365d`, immutable `Cache-Control`, `try_files $uri @nextjs_static`). Repo adds `proxy_set_header Connection "";` in `@nextjs_static` and points `proxy_pass` to `indihub_web_upstream`. |
| **Upstreams & `4099` Loopback** | **Only functional change:** adds `upstream indihub_web_upstream` (`127.0.0.1:3005; keepalive 64;`), `upstream indihub_api_upstream` (`127.0.0.1:4001; keepalive 64;`), `server { listen 127.0.0.1:4099; ... }`, and updates `proxy_pass` from `127.0.0.1:3000`/`4000` to `http://indihub_web_upstream` / `http://indihub_api_upstream`. |

```bash
# 1. Inspect full diff between live Nginx vhost and repo template before editing
diff -u /etc/nginx/sites-available/indihub.conf /var/www/indihub/deploy/nginx/indihub-blue-green.conf || true

# 2. Surgically apply ONLY the upstream blocks, 127.0.0.1:4099 server block, static-cache keepalive/fallback, and proxy_pass upstreams
sudo python3 - <<'PY'
from pathlib import Path

conf_path = Path("/etc/nginx/sites-available/indihub.conf")
text = conf_path.read_text(encoding="utf-8")

upstreams_and_worker_proxy = """upstream indihub_web_upstream {
    server 127.0.0.1:3005;
    keepalive 64;
}

upstream indihub_api_upstream {
    server 127.0.0.1:4001;
    keepalive 64;
}

# Localhost-only API gateway for indihub-worker so internal maintenance polls
# always reach the active Blue/Green API slot without crossing Cloudflare/WAF.
server {
    listen 127.0.0.1:4099;
    server_name localhost;

    client_max_body_size 50m;

    location / {
        proxy_http_version 1.1;
        proxy_set_header Host api.1handindia.com;
        proxy_set_header X-Real-IP 127.0.0.1;
        proxy_set_header X-Forwarded-For 127.0.0.1;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 120s;
        proxy_pass http://indihub_api_upstream;
    }
}

"""

if "upstream indihub_web_upstream" not in text:
    anchor = "# 1. Frontend Web Storefront"
    if anchor in text:
        text = text.replace(anchor, upstreams_and_worker_proxy + anchor, 1)
    else:
        text = upstreams_and_worker_proxy + text

if "location ^~ /_next/static/" not in text:
    static_block = """    location ^~ /_next/static/ {
        alias /var/www/indihub/shared/static_cache/_next/static/;
        expires 365d;
        add_header Cache-Control "public, max-age=31536000, immutable" always;
        add_header X-Frame-Options "SAMEORIGIN" always;
        add_header X-Content-Type-Options "nosniff" always;
        add_header Referrer-Policy "strict-origin-when-cross-origin" always;
        add_header Strict-Transport-Security "max-age=63072000; includeSubDomains; preload" always;
        access_log off;
        try_files $uri @nextjs_static;
    }

    location @nextjs_static {
        proxy_http_version 1.1;
        proxy_set_header Connection "";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_pass http://indihub_web_upstream;
    }

"""
    target = "    location / {\n        proxy_http_version 1.1;"
    if target not in text:
        raise SystemExit("Could not locate storefront location / anchor to insert static cache block")
    text = text.replace(target, static_block + target, 1)
elif 'proxy_set_header Connection "";' not in text and "location @nextjs_static {\n        proxy_http_version 1.1;" in text:
    text = text.replace(
        "location @nextjs_static {\n        proxy_http_version 1.1;",
        'location @nextjs_static {\n        proxy_http_version 1.1;\n        proxy_set_header Connection "";',
        1,
    )

text = text.replace("proxy_pass http://127.0.0.1:3000;", "proxy_pass http://indihub_web_upstream;")
text = text.replace("proxy_pass http://127.0.0.1:4000;", "proxy_pass http://indihub_api_upstream;")

for required in (
    "upstream indihub_web_upstream",
    "upstream indihub_api_upstream",
    "listen 127.0.0.1:4099;",
    "location ^~ /_next/static/",
    "proxy_pass http://indihub_web_upstream;",
    "proxy_pass http://indihub_api_upstream;",
):
    if required not in text:
        raise SystemExit(f"Verification failed, missing required directive: {required}")

for forbidden in ("127.0.0.1:3000", "127.0.0.1:4000"):
    if forbidden in text:
        raise SystemExit(f"Verification failed, legacy PM2 upstream still present: {forbidden}")

conf_path.write_text(text, encoding="utf-8")
print("Updated /etc/nginx/sites-available/indihub.conf surgically.")
PY

# 3. Verify exact delta against latest pre-edit backup, test syntax, and reload without dropping connections
LATEST_NGINX_BAK="$(ls -t /home/indihub/backups/pre-docker-*/indihub.conf.bak | head -n 1)"
diff -u "$LATEST_NGINX_BAK" /etc/nginx/sites-available/indihub.conf || true
sudo nginx -t && sudo systemctl reload nginx

# 4. Verify live public routes + internal worker gateway immediately:
curl -fsSL https://api.1handindia.com/api/health
curl -fsS -I https://1handindia.com/ | head -n 10
curl -fsSL http://127.0.0.1:4099/api/health
```

#### Immediate Post-Reload Logged-In Auth Smoke Test (Gate Before Step 7 Worker Handoff)

Run this **immediately after Nginx reload and before stopping `indihub-worker`** so the intentional Clerk runtime activation (Section 4.2) is proven safe on live sessions:

1. **Customer (logged in):** Sign in via `https://1handindia.com/sign-in`, open `https://1handindia.com/account` and `https://1handindia.com/account/orders`, then hard-reload — confirm authenticated account/orders state renders cleanly with zero redirect loop back to `/sign-in`.
2. **Seller `/seller/orders` (logged in):** Verify unauthenticated `/seller/orders` returns `307` → `/seller/sign-in?redirect_url=%2Fseller%2Forders`, then sign in as a seller, navigate to `https://1handindia.com/seller/orders`, and hard-reload — confirm HTTP `200` orders view renders with zero redirect back to `/seller/sign-in` and zero sign-in loop.
3. **Admin login:** Sign in at `https://1handindia.com/admin/login` (`POST /api/admin/auth/login`), navigate to `/admin` and `/admin/settings/general`, and hard-reload — confirm the dashboard remains authenticated with zero unexpected redirect to `/admin/login`.

> **Rollback Trigger Gate:** If **any sign-in loop or unexpected redirect** occurs on a logged-in customer, seller (`/seller/orders`), or admin route, **STOP — do NOT proceed to Step 7 worker handoff — roll back Nginx at once** via Section 9 (`A-1` step 1).

### Step 7: Drain PM2 Connections, Single-Worker Handoff & Start 24h Soak (Run Only After Step 6 Auth Smoke Tests Pass)
```bash
sleep 20

# Strict single-worker handoff (never two workers simultaneously)
pm2 stop indihub-worker
docker compose -f docker-compose.prod.yml --env-file .env.production --profile worker up -d --no-deps worker
docker compose -f docker-compose.prod.yml --env-file .env.production logs --tail=30 worker

# Delete ONLY indihub-worker from PM2 now; keep indihub-web (3000) and indihub-api (4000) idle for a 24h soak
pm2 delete indihub-worker
pm2 save
pm2 list
```

### Step 8: Post-Cutover Smoke-Test Checklist (Complete Before Ending Cutover Window)

Verify all five checks against live `https://1handindia.com` / `https://api.1handindia.com` (and Docker worker logs):

1. **Login (Storefront + Seller + Admin):**
   - Customer sign-in via Clerk (`https://1handindia.com/sign-in`) completes cleanly and loads `/account` and `/account/orders` without sign-in loops or unexpected redirects.
   - Seller sign-in completes cleanly and loads `https://1handindia.com/seller/orders` (including hard reload) without looping back to `/seller/sign-in` or unexpected redirects.
   - Standalone Admin login (`https://1handindia.com/admin/login`) authenticates (`POST /api/admin/auth/login`) and loads `/admin` without unexpected redirects, console errors, or network errors.
2. **Product Page & Static Assets:**
   - Open a live product detail page (`/products/<slug>`) in a fresh browser tab + hard reload: verify HTTP `200`, product images render cleanly, zero `404` responses under `/_next/static/`, and `curl -fsS -I` on a static chunk returns `Cache-Control: public, max-age=31536000, immutable`.
3. **Order Flow:**
   - Add a product to cart -> open checkout -> confirm delivery options / server pricing quote -> place a test order (COD or Razorpay checkout initialization) -> verify order renders in Customer Orders and Seller Hub without `NEXT_DEPLOYMENT_ID` or Server Action errors.
4. **Image / File Upload:**
   - Upload a product image or private seller/order document via UI -> confirm `200`/`201` upload response, file appears on host `/var/www/indihub/storage` (or `apps/api/storage`), and authenticated preview/download works cleanly.
5. **Worker Processing (Heartbeat + Real Job):**
   - Verify container logs (`docker compose -f docker-compose.prod.yml --env-file .env.production logs --since 5m worker`) show:
     - Boot & keep-alive heartbeat: `"1HandIndia worker scaffold ready"` and `"1HandIndia worker heartbeat"` (every 30s).
     - Internal API gateway connectivity: zero `ECONNREFUSED` errors, and `sudo grep '/api/internal/' /var/log/nginx/indihub-api-access.log` (or `docker compose ... logs --since 5m api-blue`) confirms periodic loopback polls (such as `POST /api/internal/payments/expire-razorpay-reservations` every 60s via `127.0.0.1:4099`).
     - At least **one real background job processed**: e.g. save/update a staging product so `worker` logs `"PostgreSQL search index jobs processed"` (polled every 5s), or trigger a transactional email / report export and confirm completion in worker logs (`"Email notification job completed"` / report export completion).

### Step 9: Post-24h Soak PM2 Cleanup (After 24h Clean Production Traffic)

Once `blue` (`3005`/`4001`) + `worker` have served clean traffic for 24 hours with zero rollback needed, remove the two remaining idle PM2 processes (all sibling sites remain untouched):

```bash
pm2 delete indihub-web indihub-api
pm2 save
pm2 list
```

---

## 7. Future Zero-Downtime Blue/Green Deployments

After initial cutover, every release alternates automatically between `blue` (`3005`/`4001`) and `green` (`3006`/`4002`).

**Single-command updater & deployer (recommended):**
```bash
cd /var/www/indihub
bash scripts/deploy/update-and-deploy.sh
```
This single wrapper handles `.env.production` backup, `git pull --ff-only`, Prisma migration status verification (requiring backup + approval before applying migrations), `deploy-blue-green.sh --with-worker --prune-static-days 7`, and post-deploy verification. Common flags:
- `--edit-env`: back up `.env.production` and open it in `$EDITOR`/`nano` before pulling & rebuilding.
- `--env-only`: edit `.env.production` and rotate slots without `git pull` or migration checks.
- `--migrate`: if pending Prisma migrations exist, automatically take a verified `pg_dump -Fc` backup first and apply them during deploy.
- `--dry-run`: preview every planned action without modifying env, git, DB, Nginx, or containers.

**Direct Blue/Green script (without git/env wrapper):**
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

**Planned Maintenance Reboot Test (Run After Step 9 Post-24h Soak PM2 Cleanup):**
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

### A-1. Instant Rollback During 24h Soak Period (PM2 `indihub-web`/`indihub-api` Still Idle on `3000`/`4000`)

**Trigger immediately** on any outage, elevated 5xx rate, static chunk/Server Action error, or **any sign-in loop or unexpected redirect on a logged-in route** (customer, seller `/seller/orders`, or admin) after Nginx cutover.

Because `indihub-web` (`3000`) and `indihub-api` (`4000`) remain live in PM2 during the 24-hour soak, rolling back requires only restoring Nginx, handing back the single worker instance (if Step 7 ran), and stopping the Docker containers:

```bash
# 1. Restore pre-migration Nginx config and reload (routes public traffic back to PM2 3000/4000)
sudo cp /home/indihub/backups/pre-docker-<TIMESTAMP>/indihub.conf.bak /etc/nginx/sites-available/indihub.conf
sudo nginx -t && sudo systemctl reload nginx

# 2. Drain in-flight requests on Docker blue, then strict single-worker handback to PM2
sleep 20
cd /var/www/indihub
docker compose -f docker-compose.prod.yml --env-file .env.production --profile worker stop worker || true
pm2 start /var/www/indihub/ecosystem.config.js --only indihub-worker --env production
pm2 save
pm2 list

# 3. Verify live PM2 routes, then stop Docker blue/green web & api containers
curl -fsSL https://api.1handindia.com/api/health
curl -fsS -I https://1handindia.com/ | head -n 10
docker compose -f docker-compose.prod.yml --env-file .env.production --profile blue --profile green down
```

### A-2. Full Rollback After 24h Soak Period (PM2 Processes Already Deleted)
```bash
# 1. Restore pre-migration Nginx config and reload
sudo cp /home/indihub/backups/pre-docker-<TIMESTAMP>/indihub.conf.bak /etc/nginx/sites-available/indihub.conf
sudo nginx -t && sudo systemctl reload nginx

# 2. Stop Docker worker first, then restore all three PM2 1HandIndia processes
cd /var/www/indihub
docker compose -f docker-compose.prod.yml --env-file .env.production --profile worker stop worker || true
pm2 resurrect /home/indihub/backups/pre-docker-<TIMESTAMP>/dump.pm2.bak || pm2 start /var/www/indihub/ecosystem.config.js --only indihub-api,indihub-web,indihub-worker --env production
pm2 save
pm2 list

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
