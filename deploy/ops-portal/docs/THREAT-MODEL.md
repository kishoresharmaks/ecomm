# Threat Model — 1HandIndia DevOps & Security Console (`dev-prod.1handindia.com`)

## 1. System Boundary & Assets Protected

- **High-Value Assets**:
  - Root firewall rules (`csf -d` / `csf -dr`) affecting VPS traffic.
  - Encrypted Cloudflare R2 backup metadata & backup/restore systemd triggers.
  - Docker container lifecycle control (`indihub-*`, `portainer`).
  - Host security telemetry (`/var/log/auth.log`, `/var/log/lfd.log`, listening ports, Let's Encrypt cert expiry).
  - Tamper-evident operator audit logs (`audit.jsonl`).
  - Private API OpenAPI contract (`docs/architecture/contracts/openapi.json`).
- **Assets Explicitly Excluded / Never Exposed to Portal UI**:
  - `/etc/indihub/backup.env` (`RESTIC_PASSWORD`, R2 keys), `/var/www/indihub/.env*`, PostgreSQL/Redis passwords, and R2 snapshot file contents (`restic dump` / `restic restore` over HTTP intentionally absent).
  - Stateful container restart or destructive DB drops/restores.

---

## 2. STRIDE Threat Analysis & Controls

| Threat | Vector | Implemented Mitigation | Residual Risk |
| :--- | :--- | :--- | :--- |
| **Spoofing** | Forged `Cf-Access-Jwt-Assertion` or `CF_Authorization` cookie; spoofed `Cf-Access-Authenticated-User-Email` header. | Cryptographic `RS256` verification against Cloudflare team JWKS; strict `iss`, `aud`, `exp`, `iat`, `nbf`, allowlisted email, and identity-header consistency check (`server/auth.ts`). `OPS_DISABLE_AUTH` rejected when `NODE_ENV=production`. | Compromise of Cloudflare Access identity provider or authorized operator Google/OTP email account. |
| **Tampering** | Modifying `audit.jsonl`, tampering POST parameters, altering JSON payload types. | SHA-256 sequential hash chaining (`seq`, `prevHash`, `hash`) with serialized write queue, `0600` file perms, strict JSON object schema & size checks (`400`/`413`). | Direct root shell compromise on `indihub-vps` can overwrite local files unless synced off-site to R2. |
| **Repudiation** | Denying who triggered container restart, IP block/unblock, or backup run. | Every `POST` action records authenticated `actor` email, ISO timestamp, action, target, success flag, redacted detail, and chained SHA-256 digest in `audit.jsonl`. | Operator account compromise allows attribution only to compromised identity. |
| **Information Disclosure** | Public port `3500` exposure; secret leak in logs/errors; R2 secret extraction; OpenAPI leakage; proxied `/healthz`. | Service binds `127.0.0.1:3500` only; `/healthz` exempts **only** non-proxied loopback; `redactSecrets()` scrubs Bearer/JWT/env secrets; R2 browser only exposes paths/sizes (`r2-ls`); `X-Robots-Tag: noindex`. | Authenticated admin can inspect non-secret runtime logs and container status (intended role privilege). |
| **Denial of Service** | Overlapping backup/restart storms; SSE socket/memory exhaustion; oversized JSON payloads; event-loop blocking. | In-flight server mutation mutex returns `409 Conflict`; `MAX_SSE_CLIENTS=20` / `MAX_SSE_PER_ACTOR=5` returns `429`; `readJsonBody` capped at `16 KiB`; bounded HTTP/TCP/exec timeouts; systemd `MemoryMax=512M` & `CPUQuota=80%`; async `statfs`/`stat`. | Saturated inbound VPS NIC or Cloudflare outage requires SSH/Contabo console recovery. |
| **Elevation of Privilege** | Command injection via container name, snapshot ID, CSF IP/comment, or `sudo` wildcard abuse. | Node uses `execFile` cleanly; `sudoers` restricts `indihub` strictly to `/usr/local/sbin/indihub-ops-exec` (`0750 root:root`); helper sanitizes `PATH`/`IFS`, enforces `require_argc`, validates via strict regex + Python `ipaddress` (forbidding private/CGNAT/loopback blocks). | Vulnerability inside `restic`, `csf`, `openssl`, or Linux kernel/Docker daemon itself. |

---

## 3. Trust Boundaries

1. **Public Internet -> Cloudflare Edge**: Untrusted HTTP traffic terminated by Cloudflare Access Zero Trust (`One-time PIN`).
2. **Cloudflare Tunnel -> `127.0.0.1:3500`**: Local encrypted tunnel terminates on Node server; Node re-verifies Access JWT and Origin on every request.
3. **Node (`indihub`) -> Docker Socket (`/var/run/docker.sock`)**: Constrained by `validateContainerName` regex (no volume/network/exec endpoints exposed; read-only container list + allowlisted restart/logs only).
4. **Node (`indihub`) -> Root Helper (`/usr/local/sbin/indihub-ops-exec`)**: Narrow `NOPASSWD` sudo boundary enforcing subcommand allowlists and strict argument types.
