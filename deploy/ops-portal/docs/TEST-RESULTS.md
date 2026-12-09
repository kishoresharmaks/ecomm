# Verification & Test Results — `deploy/ops-portal/`

**Executed Environment:** Local Windows development workstation (`Node v24.16.0`, `pnpm v10.20.0`, `Vitest v3.2.7`, `TypeScript 5.9.3`, `Vite v6.4.6`, `esbuild v0.25.12`)  
**Note:** Destructive tests and live VPS mutations were NOT executed against production systems. Integration tests use isolated temporary directories and mocked runtime dependencies (`createOpsApp`) on ephemeral `127.0.0.1:0` loopback sockets.

---

## 1. Automated Test Suite (`pnpm.cmd --dir deploy/ops-portal test`)

**Result:** `3/3` test files passed, `18/18` tests passed (`0` skipped, `0` failed).

### Security Suite — [server/security.test.ts](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/ops-portal/server/security.test.ts) (`10` tests)
- Verified valid Cloudflare Access `RS256` JWT acceptance (`iss`, `aud`, `exp`, `iat`, `nbf`, normalized allowlisted email).
- Verified rejection of forged/wrong RSA signatures, unsupported algorithms (`alg=none`), empty `kid`, missing `iat`, future `iat`, expired `exp`, mismatched issuer, mismatched audience, unauthorized email, and malformed JWT structures.
- Verified cookie parsing safety against malformed percent-encoding (`URIError` resilient) and fail-closed rejection when `OPS_DISABLE_AUTH=true` in `NODE_ENV=production`.
- Verified CSRF protections (`Origin` canonical URL match, `Referer` prefix spoofing blocked, `Sec-Fetch-Site: cross-site` rejected, missing `Origin` + `Referer` rejected).
- Verified strict allowlists for Docker container names, Restic snapshot IDs, public/private/CGNAT/loopback/IPv4-mapped-IPv6/malformed CIDR rules (`validateBlockIp`, `validateUnblockIp`), `redactSecrets()`, and telemetry parsers (`parsePromTextfile`, `parseCsfDeny`, `parseAuthLog`, `parseSsPorts`, `parseOpenApiSpec`).

### Reliability & HTTP/SSE Integration Suite — [server/reliability.test.ts](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/ops-portal/server/reliability.test.ts) (`6` tests)
- Verified tamper-evident `audit.jsonl` concurrent write serialization (`Promise.all` of 6 records -> unbroken SHA-256 hash chain + secret redaction).
- Verified corruption and tampering detection (`corruptedLines === 1` -> `status: "degraded"`, edited payload -> `chainValid: false` + `status: "tampered"`).
- Verified live HTTP API enforcement:
  - Direct loopback `/healthz` (`200`) vs proxied/tunneled `/healthz` (`cf-ray` header -> `401`).
  - Response security headers (`X-Frame-Options: DENY`, `Permissions-Policy`, `Cross-Origin-Opener-Policy`).
  - Cross-origin POST rejection (`403`), invalid JSON syntax (`400`), non-object JSON body (`400`), oversized payload (`413`), unsupported HTTP method (`405`), path traversal attempts (`/api/backups/files?snapshotId=../etc/passwd` -> `400`; `GET /../../etc/passwd` blocked from host escape), command injection container restart attempt (`403`), non-allowlisted container (`403`), and `NaN` query resilience on `/api/logs`.
- Verified fault isolation across simulated simultaneous outages in Cloudflare edge, PostgreSQL, Redis, Prometheus (`sourceStatus: "unavailable"`), Docker (`containers: []`), and Loki (automatic Docker log fallback verified).
- Verified overlapping backup concurrency lock (`409 Conflict`), failure auditing on failed backup/restore triggers (`ok: false`), SSE `retry: 5000` + monotonic `id:` framing, `Last-Event-ID` reconnect handling, per-operator connection limit (`429` on 6th stream), and disconnect socket cleanup back to `0`.

### Frontend Helpers & Component Render Suite — [src/ui.test.ts](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/ops-portal/src/ui.test.ts) (`2` tests)
- Verified byte/duration/timestamp formatters (`formatBytes`, `formatDuration`, `formatUnixTs`, `formatIsoTime`).
- Verified SSR rendering (`renderToStaticMarkup`) without runtime hook/state errors across `<App />`, `<OverviewTab />` (including stale state badge), `<BackupsTab />` (snapshot browser, `SHA256 OK` checksum pill, Production Restore Guard banner), `<SecurityTab />`, `<ContainersTab />`, `<LogsTab />`, `<ApiExplorerTab />`, `<ConfirmModal />` (explicit Action/Target layout), and `<CommandPalette />`.

---

## 2. Build, Typecheck & Compiled Binary Smoke Check

- **`pnpm.cmd --dir deploy/ops-portal run build`**:
  - `tsc -p tsconfig.json --noEmit && tsc -p tsconfig.server.json --noEmit`: exited `0`.
  - Vite client bundle (`dist/public/`): `index.html` (`0.58 kB`), CSS (`37.93 kB`), JS (`321.22 kB` / `90.32 kB` gzip).
  - esbuild server bundle (`dist/server.mjs`): `76.7 kB`, exited `0`.
- **Built Bundle Loopback Check (`node deploy/ops-portal/dist/server.mjs` on `127.0.0.1:3599`)**:
  - `GET /healthz` (direct loopback): `200 {"ok":true,"service":"indihub-ops-portal","overallStatus":"up"}`.
  - `GET /healthz` (tunneled `cf-ray` header): `401 {"error":"Missing Cloudflare Access JWT assertion"}`.
  - `GET /api/snapshot` (unauthenticated): `401 {"error":"Missing Cloudflare Access JWT assertion"}`.
