# Break-Glass Emergency Recovery Runbook

**Service:** `indihub-ops.service` (`127.0.0.1:3500`)  
**Public Edge:** `https://dev-prod.1handindia.com`  
**VPS Host:** `indihub-vps` (`62.72.43.30`)

> [!CAUTION]
> Never bind `OPS_HOST=0.0.0.0`, never open TCP port `3500` in CSF/firewall, and never set `OPS_DISABLE_AUTH=true` in `/etc/indihub/ops-portal.env` to "fix" login issues. All break-glass recovery happens strictly over **SSH (`127.0.0.1` loopback tunneling)**.

---

## Scenario A — Cloudflare Access Outage / Identity Login Unavailable

Symptoms: Browser hangs or receives `5xx`/`403` from `*.cloudflareaccess.com`, or One-time PIN emails fail during an incident while the VPS and services remain up.

1. **Connect via SSH with local port forward (zero public exposure)**:
   ```bash
   ssh -N -L 13500:127.0.0.1:3500 indihub@62.72.43.30
   ```
   *(If SSH directly to `indihub@62.72.43.30` is blocked by CSF/ISP IP change, connect via Contabo Cloud Console VNC/Recovery first and temporarily allow your IP in `/etc/csf/csf.allow` -> `sudo csf -r`.)*
2. **Do NOT disable authentication on the shared portal**; instead, inspect health, backups, logs, firewall, and containers directly over SSH:
   ```bash
   # Verify portal API health directly on loopback
   curl -fsS http://127.0.0.1:3500/healthz

   # Query security & backup telemetry using the scoped helper
   sudo /usr/local/sbin/indihub-ops-exec security-summary | python3 -m json.tool | head -n 40
   sudo /usr/local/sbin/indihub-ops-exec r2-snapshots | python3 -m json.tool
   ```
3. **Inspect audit log integrity cleanly**:
   ```bash
   sudo -u indihub tail -n 20 /var/www/indihub/shared/ops-portal/audit.jsonl
   ```

---

## Scenario B — Cloudflare Tunnel (`cloudflared`) Outage (`502` / `530` on `dev-prod.1handindia.com`)

1. **Check `cloudflared` daemon and outbound port `7844`**:
   ```bash
   sudo systemctl status cloudflared --no-pager -l
   sudo journalctl -u cloudflared -n 60 --no-pager
   ```
2. **Verify CSF outbound QUIC/HTTPS rules (port `7844` must be open in `TCP_OUT`/`UDP_OUT`)**:
   ```bash
   sudo grep -E '^(TCP_OUT|UDP_OUT|TCP6_OUT|UDP6_OUT)' /etc/csf/csf.conf
   ```
3. **Restart tunnel cleanly**:
   ```bash
   sudo systemctl restart cloudflared
   sudo systemctl status cloudflared --no-pager
   ```
4. **While Cloudflare Tunnel is down**, check Ops Portal loopback availability locally:
   ```bash
   curl -fsS http://127.0.0.1:3500/healthz
   ```

---

## Scenario C — `indihub-ops.service` Crashed or Unresponsive

1. **Inspect systemd state & logs**:
   ```bash
   systemctl status indihub-ops.service --no-pager -l
   sudo journalctl -u indihub-ops.service -n 100 --no-pager
   ```
2. **Verify loopback listener and verify no public exposure**:
   ```bash
   ss -tlnp | grep ':3500'
   # Expected bind address: 127.0.0.1:3500 ONLY (never 0.0.0.0:3500 or [::]:3500)
   ```
3. **Verify environment config (`chmod 600 root:root`) and sudoers syntax**:
   ```bash
   sudo ls -l /etc/indihub/ops-portal.env /usr/local/sbin/indihub-ops-exec /etc/sudoers.d/indihub-ops
   sudo visudo -cf /etc/sudoers.d/indihub-ops
   ```
   Confirm `OPS_DISABLE_AUTH=false` and `OPS_HOST=127.0.0.1` are present without printing secrets.
4. **Rebuild if bundle files (`dist/server.mjs` or `dist/public/index.html`) are missing/corrupt**:
   ```bash
   sudo -u indihub bash -c "cd /var/www/indihub/deploy/ops-portal && pnpm install --frozen-lockfile && pnpm run build"
   ```
5. **Restart & verify readiness**:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl restart indihub-ops.service
   curl -fsS http://127.0.0.1:3500/healthz
   ```

---

## Scenario D — Host-Level Emergency CSF / Backup Recovery Without UI

If Node.js or `indihub-ops.service` cannot start at all during an active attack or DB outage:

- **Unblock your own operator IP in CSF**:
  ```bash
  sudo csf -dr <YOUR_PUBLIC_IP>
  sudo csf -g <YOUR_PUBLIC_IP>
  ```
- **Run emergency R2 backup / verify dumps directly**:
  ```bash
  sudo /usr/local/sbin/indihub-backup
  sudo /usr/local/sbin/indihub-restore-test
  ```
- **Inspect application containers directly**:
  ```bash
  docker ps --format "table {{.Names}}\t{{.State}}\t{{.Status}}"
  docker logs --tail 80 indihub-api-green
  ```
