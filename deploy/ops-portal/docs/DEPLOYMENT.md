# Deployment Guide — 1HandIndia DevOps & Security Console

**Domain:** `https://dev-prod.1handindia.com`  
**Service Unit:** `indihub-ops.service` (`127.0.0.1:3500`)  
**Rollback Checkpoint:** Baseline commit `b2cb4bb` (`Ecomm main`)

> [!IMPORTANT]
> Do not execute VPS deployment commands automatically without explicit operator approval. Verify pre-deployment checks below before running on `indihub-vps`.

---

## 1. Infrastructure Routing (Already Provisioned on Cloudflare)

- **DNS Record**: Proxied CNAME `dev-prod.1handindia.com` -> `00ab225a-e51c-4e19-8a6c-d9f0380141c9.cfargotunnel.com`
- **Cloudflare Access App**: `1HandIndia DevOps & Security` (`aud: cf66b7b88686de0f052dde8e577e3d8a4d09f1e3f0d5a7ab4e7de658a175c0bb`), attached to reusable policy `1HandIndia Ops Admins` (`vsgroupstn@gmail.com`, `krishkishoreks@gmail.com`)
- **Cloudflare Tunnel Ingress**: `dev-prod.1handindia.com -> http://127.0.0.1:3500` with Cloudflare Access JWT verification (`teamName: proud-band-92d7`)

---

## 2. Pre-Deployment Checklist (Verified Locally)

1. `pnpm.cmd --dir deploy/ops-portal install --frozen-lockfile` passes without modifying root workspace `pnpm-lock.yaml`.
2. `pnpm.cmd --dir deploy/ops-portal test` passes (`3/3` test files, `18/18` tests).
3. `pnpm.cmd --dir deploy/ops-portal run build` exits `0` (`typecheck` + `vite build` + `esbuild dist/server.mjs`).
4. Systemd unit [indihub-ops.service](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/ops-portal/host/indihub-ops.service) sets `User=indihub`, `UMask=0027`, `MemoryMax=512M`, `CPUQuota=80%`, `OPS_HOST=127.0.0.1`, `OPS_PORT=3500`, `OPS_DISABLE_AUTH=false`.
5. Sudoers template in [install-ops-portal.sh](file:///e:/PROJECT%20WORKS/Clients/ecomm/deploy/ops-portal/host/install-ops-portal.sh) grants `NOPASSWD` solely on `/usr/local/sbin/indihub-ops-exec` and passes `visudo -cf`.
6. Create pre-deploy rollback checkpoint on VPS before updating `/var/www/indihub`:
   ```bash
   git -C /var/www/indihub rev-parse HEAD
   sudo /usr/local/sbin/indihub-backup
   ```

---

## 3. Exact VPS Deployment Commands (Run on `indihub@vmi3490799` After Approval)

```bash
cd /var/www/indihub && git pull --ff-only && sudo bash /var/www/indihub/deploy/ops-portal/host/install-ops-portal.sh
```

What `install-ops-portal.sh` executes deterministically:
1. Creates `/var/www/indihub/shared/ops-portal` (`chmod 750 indihub:indihub`) and hardens existing `audit*.jsonl` / `r2-cache.json` files (`chmod 600`).
2. Installs isolated dependencies (`pnpm --dir .../deploy/ops-portal install --frozen-lockfile`) and builds `dist/public/*` + `dist/server.mjs` as `indihub`.
3. Installs `/usr/local/sbin/indihub-ops-exec` (`root:root`, `chmod 750`, LF-stripped).
4. Writes `/etc/sudoers.d/indihub-ops` (`chmod 440`, validated with `visudo -cf`).
5. Writes `/etc/indihub/ops-portal.env` (`root:root`, `chmod 600`, `OPS_DISABLE_AUTH=false`).
6. Installs `/etc/systemd/system/indihub-ops.service` with resolved host `node` path, reloads systemd, enables and restarts `indihub-ops.service`.
7. Polls loopback `http://127.0.0.1:3500/healthz` and prints socket/service status.

---

## 4. Post-Deployment Verification Commands

```bash
# 1. Confirm loopback-only bind (must show 127.0.0.1:3500, NEVER 0.0.0.0:3500)
ss -tlnp | grep ':3500'

# 2. Confirm direct loopback healthz returns 200 OK
curl -fsS http://127.0.0.1:3500/healthz

# 3. Confirm direct unauthenticated API fails closed (401)
curl -i -s http://127.0.0.1:3500/api/snapshot | head -n 10

# 4. Confirm tunneled healthz fails closed (401) when proxy headers are present
curl -i -s -H "cf-ray: test" http://127.0.0.1:3500/healthz | head -n 10

# 5. Confirm systemd unit active & journal clean
systemctl status indihub-ops.service --no-pager -l
sudo journalctl -u indihub-ops.service -n 30 --no-pager

# 6. Confirm Cloudflare Access gate externally returns 302 login challenge
curl -sI https://dev-prod.1handindia.com/ | head -n 10
```

---

## 5. Rollback Procedure

If any issue occurs after deploying a new commit:

```bash
# 1. Stop affected service cleanly or revert to baseline commit b2cb4bb
cd /var/www/indihub
git checkout b2cb4bb -- deploy/ops-portal
sudo bash /var/www/indihub/deploy/ops-portal/host/install-ops-portal.sh

# Or disable portal immediately without touching the rest of the marketplace:
sudo systemctl disable --now indihub-ops.service
```
