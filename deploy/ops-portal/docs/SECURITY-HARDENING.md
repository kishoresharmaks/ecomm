# Security Hardening Architecture — `deploy/ops-portal/`

**Portal URL:** `https://dev-prod.1handindia.com`  
**Runtime:** Standalone Node 22 (`indihub-ops.service`) bound to `127.0.0.1:3500`  
**Service Identity:** `indihub` (`SupplementaryGroups=docker adm`)

---

## 1. Zero Trust & Independent Authentication (`server/auth.ts`)

1. **Dual-Layer Verification (Edge + Origin)**:
   - Cloudflare Access sits in front of `dev-prod.1handindia.com` (policy `1HandIndia Ops Admins`: `vsgroupstn@gmail.com`, `krishkishoreks@gmail.com`).
   - Even after Cloudflare Access passes traffic through the tunnel (`indihub-vps-ops`), the origin server independently verifies every UI, API, and SSE request via `verifyAccessRequest()`.
2. **Cryptographic JWT Validation (`RS256`)**:
   - Fetches and caches Cloudflare Access JWKS public keys from `https://proud-band-92d7.cloudflareaccess.com/cdn-cgi/access/certs` (refreshes automatically on unknown `kid` or after 5 minutes).
   - Verifies `alg === "RS256"`, `typ === "JWT"`, non-empty `kid`, RSA-SHA256 signature, issuer (`iss === teamDomain`), audience tag (`aud`), expiration (`exp > now`), issued-at (`iat <= now + 30`, valid lifetime `<= 30d`), optional `nbf <= now + 30`, and allowlisted email (`allowedEmails`).
   - Cross-checks `Cf-Access-Authenticated-User-Email` (when present) against the cryptographically verified JWT `email`; mismatches return `403`.
   - Enforces fail-closed startup/request handling: `OPS_DISABLE_AUTH=true` is explicitly rejected whenever `NODE_ENV === "production"`, and incomplete auth config rejects requests with `500`.
   - Malformed cookies cannot trigger unhandled `URIError` exceptions (`parseCookies` wraps `decodeURIComponent` safely).
3. **Loopback-Only `/healthz` Separation**:
   - Direct local health probes (`127.0.0.1` / `::1` without `cf-ray`, `cf-connecting-ip`, `x-forwarded-for`, or Access headers) receive minimal JSON `{ ok, service, overallStatus }`.
   - Any `/healthz` request traversing Cloudflare Tunnel or proxies requires full Access JWT authentication.

---

## 2. CSRF, Headers & Payload Controls (`server/index.ts`)

- **CSRF & Origin Enforcement**:
  - `GET` and `HEAD` routes never mutate host state.
  - All `POST` endpoints pass `verifyMutationOrigin()`, which rejects `Sec-Fetch-Site: cross-site` and enforces canonical URL `origin` equality (`https://dev-prod.1handindia.com`) or canonical `referer` origin when `origin` is absent.
  - Unknown HTTP methods return `405 Method Not Allowed`.
- **Security Headers on Every Response**:
  - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: no-referrer`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cross-Origin-Resource-Policy: same-origin`
  - `X-Robots-Tag: noindex, nofollow, noarchive`
  - `Cache-Control: no-store` on API JSON and SPA HTML (`immutable` on hashed `/assets/*`).
- **Payload & Concurrency Guards**:
  - `readJsonBody` enforces a strict `16 KiB` ceiling (`413 Payload Too Large`) and requires valid JSON objects (`400 Bad Request`).
  - Zero-body `POST` routes drain and cap bodies (`4 KiB`, `413` on abuse).
  - Server-side `inFlightMutations` mutex returns `409 Conflict` for duplicate concurrent mutations on the same target/domain.

---

## 3. Input Allowlists & Scoped Root Helper (`server/allowlist.ts`, `host/indihub-ops-exec.sh`)

- **No Shell Interpolation**: Node backend uses `execFile("sudo", ["-n", execBin, ...args])` only (`MAX_BUFFER 4 MiB`, bounded timeouts).
- **Root Helper Environment & Arg Hardening**:
  - Installed at `/usr/local/sbin/indihub-ops-exec` (`root:root`, `chmod 750`).
  - Resets `PATH="/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"`, `LC_ALL="C.UTF-8"`, `IFS=$' \t\n'`, `umask 077`, and clears inherited secrets (`BASH_ENV`, `ENV`, `CDPATH`, `RESTIC_*`, `AWS_*`) prior to subcommand execution.
  - Rejects unexpected trailing positional arguments via strict `require_argc`.
- **Sudoers Scope (`/etc/sudoers.d/indihub-ops`, `chmod 440`, `visudo -cf` verified)**:
  ```sudoers
  indihub ALL=(root) NOPASSWD: /usr/local/sbin/indihub-ops-exec
  ```
- **Validated Parameter Domains**:
  - **Containers**: Restricted to `^(indihub-(api|web)-(blue|green)|indihub-(worker|grafana|prometheus|loki|promtail|cadvisor|node-exporter|redis-exporter|postgres-exporter|blackbox-exporter)|portainer)$`. Stateful datastores (`postgresql`, `indihub-redis`) cannot be restarted from the portal.
  - **R2 Snapshots**: Restricted to `^([a-f0-9]{8,64}|latest)$`; `r2-ls` normalizes paths, drops `..` segments, limits to 500 entries, and intentionally exposes **path metadata only** (never file bytes or secrets).
  - **CSF Firewall**: `validateBlockIp` & `csf-deny` allow public IPv4/IPv6/CIDR (`prefix >= 8`) only, blocking loopback (`127/8`, `::1`), RFC1918 private (`10/8`, `172.16/12`, `192.168/16`, `fc/fd`), link-local (`169.254/16`, `fe80::`), CGNAT (`100.64/10`), IPv4-mapped IPv6 (`::ffff:`), multicast/unspecified ranges, and malformed multi-slash strings. `validateUnblockIp` validates unblock targets cleanly before calling `csf -dr`.

---

## 4. Audit Trail Integrity, Rotation & Off-Site Strategy (`server/audit.ts`)

- **Storage & Permissions**: Stored under `/var/www/indihub/shared/ops-portal/audit.jsonl` (`indihub:indihub`, `0600` file mode inside `0750` state dir).
- **Tamper-Evident Hash Chaining**:
  - Writes are serialized through an in-process async mutex queue (`enqueueAuditWrite`).
  - Each record contains `seq`, `timestamp`, `actor`, `action`, `target`, `ok`, `detail`, `prevHash`, and `hash = sha256(canonicalJson(prevHash, fields))`.
  - Secret strings (`Bearer ...`, JWTs `eyJ...`, `RESTIC_PASSWORD=`, `AWS_SECRET_ACCESS_KEY=`, etc.) are scrubbed via `redactSecrets()` prior to persistence.
  - On load (`loadAuditState`), the server verifies JSON structure and recomputes the SHA-256 chain. Malformed lines set `auditIntegrity.status = "degraded"` (`corruptedLines > 0`); hash mismatches set `auditIntegrity.status = "tampered"` (`chainValid = false`), surfaced visibly in the UI.
- **Rotation & Retention**:
  - Active `audit.jsonl` rotates atomically inside Node when `>= 2 MiB` into `audit.1.jsonl` through `audit.5.jsonl`, preserving cryptographic hash linkage across file boundaries.
- **Off-Site Audit Backup Strategy**:
  - Include `/var/www/indihub/shared/ops-portal` in nightly `indihub-backup` off-site R2 snapshots (`restic` AES-256) or run a nightly root timer syncing `audit*.jsonl` into a separate write-restricted R2 prefix (`s3:.../indihub-vps-backups/ops-audit`) so local root compromise cannot silently erase prior encrypted off-site snapshots.

---

## 5. Systemd Service Hardening (`host/indihub-ops.service`)

- Runs as non-root `indihub` with `SupplementaryGroups=docker adm`, `UMask=0027`, `LimitNOFILE=8192`, `MemoryMax=512M`, `CPUQuota=80%`, `PrivateTmp=yes`, `ProtectKernelTunables=yes`, `ProtectKernelModules=yes`, `ProtectControlGroups=yes`, `RestrictNamespaces=yes`.
- `NoNewPrivileges=no` is required solely so `indihub` can invoke `sudo -n /usr/local/sbin/indihub-ops-exec`; root privilege never persists inside the Node process.
