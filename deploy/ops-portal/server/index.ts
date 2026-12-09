import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AuditEntry, BackupState, PortalSnapshot, SecurityState } from "../shared/types.js";
import { validateContainerName, validateSnapshotId } from "./allowlist.js";
import { verifyAccessRequest, verifyMutationOrigin, type AccessAuthConfig } from "./auth.js";
import {
  appendAuditEntry,
  blockCsfIp,
  collectAlerts,
  collectBackupState,
  collectContainers,
  collectHostMetrics,
  collectProbes,
  collectSecurityState,
  collectSystemdUnits,
  deriveActiveSlot,
  deriveOverallStatus,
  fetchDockerLogs,
  listR2SnapshotFiles,
  loadAuditEntries,
  loadOpenApiCatalog,
  queryLokiLogs,
  restartDockerContainer,
  triggerSystemdJob,
  unblockCsfIp,
  type RuntimeConfig,
} from "./collectors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function resolvePublicDir(): string {
  const candidateA = path.resolve(__dirname, "public");
  if (fs.existsSync(path.join(candidateA, "index.html"))) return candidateA;
  const candidateB = path.resolve(__dirname, "..", "dist", "public");
  if (fs.existsSync(path.join(candidateB, "index.html"))) return candidateB;
  return candidateA;
}

const PUBLIC_DIR = resolvePublicDir();
const HOST = process.env.OPS_HOST || "127.0.0.1";
const PORT = Number(process.env.OPS_PORT || 3500);

const runtimeConfig: RuntimeConfig = {
  repoDir: process.env.OPS_REPO_DIR || "/var/www/indihub",
  stateDir: process.env.OPS_STATE_DIR || "/var/www/indihub/shared/ops-portal",
  textfileDir: process.env.OPS_TEXTFILE_DIR || "/var/www/indihub/shared/monitoring/textfile",
  execBin: process.env.OPS_EXEC_BIN || "/usr/local/sbin/indihub-ops-exec",
};

const authConfig: AccessAuthConfig = {
  teamDomain: process.env.OPS_CF_TEAM_DOMAIN || "https://proud-band-92d7.cloudflareaccess.com",
  audTag:
    process.env.OPS_CF_AUD_TAG ||
    "cf66b7b88686de0f052dde8e577e3d8a4d09f1e3f0d5a7ab4e7de658a175c0bb",
  allowedEmails: new Set(
    (process.env.OPS_ALLOWED_EMAILS || "vsgroupstn@gmail.com,krishkishoreks@gmail.com")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  ),
  expectedOrigin: process.env.OPS_EXPECTED_ORIGIN || "https://dev-prod.1handindia.com",
  bypassForDev: process.env.OPS_DISABLE_AUTH === "true",
};

const initialBackups: BackupState = {
  metrics: {
    lastStatus: null,
    lastAttemptTs: null,
    lastSuccessTs: null,
    durationSec: null,
    localBytes: null,
    r2Configured: false,
    r2SnapshotCount: 0,
    restoreTestLastStatus: null,
    restoreTestLastSuccessTs: null,
    restoreTestDurationSec: null,
    restoreTestTablesProd: null,
    restoreTestTablesStaging: null,
    restoreTestUsersProd: null,
    restoreTestUsersStaging: null,
  },
  r2Snapshots: [],
  r2LastSyncedAt: null,
  r2SyncError: null,
  localBackups: [],
  backupLogTail: [],
  restoreLogTail: [],
  activeJob: null,
};

const initialSecurity: SecurityState = {
  collectedAt: null,
  error: null,
  csfDenyList: [],
  lfdRecentBlocks: [],
  sshFailures: { recentFailures24h: 0, topOffenders: [], recentLines: [] },
  listeningPorts: [],
  tlsCerts: [],
  aptSecurityUpdatesCount: 0,
  aptSecurityPackages: [],
};

let state: PortalSnapshot = {
  generatedAt: new Date().toISOString(),
  userEmail: "operator@1handindia.com",
  activeSlot: "unknown",
  overallStatus: "up",
  host: null,
  probes: [],
  containers: [],
  systemdUnits: [],
  alerts: { sourceStatus: "ok", error: null, items: [] },
  backups: initialBackups,
  security: initialSecurity,
  auditLog: [],
  syncStatus: {
    probesLastAt: null,
    securityLastAt: null,
    r2LastAt: null,
  },
};

const sseClients = new Set<{ res: http.ServerResponse; email: string }>();

function applySecurityHeaders(res: http.ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'",
  );
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  applySecurityHeaders(res);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

async function readJsonBody(req: http.IncomingMessage, maxBytes = 16_384): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

function broadcastSnapshot(): void {
  for (const client of sseClients) {
    if (client.res.writableEnded) {
      sseClients.delete(client);
      continue;
    }
    const view: PortalSnapshot = { ...state, userEmail: client.email };
    client.res.write(`event: snapshot\ndata: ${JSON.stringify(view)}\n\n`);
  }
}

let fastSyncRunning = false;
async function runFastCycle(): Promise<void> {
  if (fastSyncRunning) return;
  fastSyncRunning = true;
  try {
    const [probes, host, containers, systemdUnits, alerts, backups] = await Promise.all([
      collectProbes(),
      collectHostMetrics(),
      collectContainers(),
      collectSystemdUnits(),
      collectAlerts(),
      collectBackupState(runtimeConfig, state.backups, false),
    ]);

    const backupSvc = systemdUnits.find((u) => u.name === "indihub-backup.service");
    const restoreSvc = systemdUnits.find((u) => u.name === "indihub-restore-test.service");
    let activeJob = state.backups.activeJob;
    if (activeJob?.type === "backup" && backupSvc && backupSvc.activeState !== "activating") {
      activeJob = null;
      void runSlowBackupCycle();
    } else if (
      activeJob?.type === "restore-test" &&
      restoreSvc &&
      restoreSvc.activeState !== "activating"
    ) {
      activeJob = null;
      void runSlowBackupCycle();
    }

    backups.activeJob = activeJob;
    const nowIso = new Date().toISOString();
    state = {
      ...state,
      generatedAt: nowIso,
      activeSlot: deriveActiveSlot(containers),
      overallStatus: deriveOverallStatus(probes, alerts.items, backups),
      host,
      probes,
      containers,
      systemdUnits,
      alerts,
      backups,
      syncStatus: {
        ...state.syncStatus,
        probesLastAt: nowIso,
      },
    };
    broadcastSnapshot();
  } finally {
    fastSyncRunning = false;
  }
}

let secSyncRunning = false;
async function runSecurityCycle(): Promise<void> {
  if (secSyncRunning) return;
  secSyncRunning = true;
  try {
    const security = await collectSecurityState(runtimeConfig);
    state = {
      ...state,
      generatedAt: new Date().toISOString(),
      security,
      syncStatus: {
        ...state.syncStatus,
        securityLastAt: security.collectedAt,
      },
    };
    broadcastSnapshot();
  } finally {
    secSyncRunning = false;
  }
}

let r2SyncRunning = false;
async function runSlowBackupCycle(): Promise<void> {
  if (r2SyncRunning) return;
  r2SyncRunning = true;
  try {
    const backups = await collectBackupState(runtimeConfig, state.backups, true);
    state = {
      ...state,
      generatedAt: new Date().toISOString(),
      overallStatus: deriveOverallStatus(state.probes, state.alerts.items, backups),
      backups,
      syncStatus: {
        ...state.syncStatus,
        r2LastAt: backups.r2LastSyncedAt,
      },
    };
    broadcastSnapshot();
  } finally {
    r2SyncRunning = false;
  }
}

async function recordAudit(
  actor: string,
  action: string,
  target: string,
  ok: boolean,
  detail: string,
): Promise<void> {
  const entry: AuditEntry = {
    timestamp: new Date().toISOString(),
    actor,
    action,
    target,
    ok,
    detail,
  };
  const auditLog = await appendAuditEntry(runtimeConfig.stateDir, entry);
  state = { ...state, auditLog };
  broadcastSnapshot();
}

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

async function serveStatic(res: http.ServerResponse, pathname: string): Promise<void> {
  const clean = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(PUBLIC_DIR, clean);
  const publicRoot = path.resolve(PUBLIC_DIR);

  if (!resolved.startsWith(publicRoot + path.sep) && resolved !== path.join(publicRoot, "index.html")) {
    sendJson(res, 403, { error: "Forbidden" });
    return;
  }

  let fileToServe = resolved;
  if (!fs.existsSync(fileToServe) || fs.statSync(fileToServe).isDirectory()) {
    fileToServe = path.join(publicRoot, "index.html");
  }

  try {
    const data = await fsp.readFile(fileToServe);
    const ext = path.extname(fileToServe);
    applySecurityHeaders(res);
    res.writeHead(200, {
      "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
      "Cache-Control":
        clean.startsWith("assets/") ? "public, max-age=31536000, immutable" : "no-store",
    });
    res.end(data);
  } catch {
    sendJson(res, 503, {
      error: "Portal frontend bundle not built yet. Run pnpm --dir deploy/ops-portal build.",
    });
  }
}

async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
  const reqUrl = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
  const pathname = reqUrl.pathname;

  if (pathname === "/healthz" && req.method === "GET") {
    sendJson(res, 200, {
      ok: true,
      service: "indihub-ops-portal",
      uptimeSec: Math.floor(process.uptime()),
      overallStatus: state.overallStatus,
    });
    return;
  }

  const authResult = await verifyAccessRequest(req, authConfig);
  if (!authResult.ok) {
    sendJson(res, authResult.status, { error: authResult.error });
    return;
  }
  const actor = authResult.email;

  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    if (!verifyMutationOrigin(req, authConfig)) {
      sendJson(res, 403, { error: "Forbidden cross-origin mutation request." });
      return;
    }
  }

  if (pathname === "/api/snapshot" && req.method === "GET") {
    sendJson(res, 200, { ...state, userEmail: actor });
    return;
  }

  if (pathname === "/api/events" && req.method === "GET") {
    applySecurityHeaders(res);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const client = { res, email: actor };
    sseClients.add(client);
    res.write(`event: snapshot\ndata: ${JSON.stringify({ ...state, userEmail: actor })}\n\n`);
    req.on("close", () => {
      sseClients.delete(client);
    });
    return;
  }

  if (pathname === "/api/backups/files" && req.method === "GET") {
    const snapshotId = reqUrl.searchParams.get("snapshotId") || "latest";
    if (!validateSnapshotId(snapshotId)) {
      sendJson(res, 400, { error: "Invalid snapshotId parameter." });
      return;
    }
    try {
      const result = await listR2SnapshotFiles(runtimeConfig, snapshotId);
      sendJson(res, 200, result);
    } catch (err) {
      sendJson(res, 502, { error: err instanceof Error ? err.message : "Failed to list R2 snapshot" });
    }
    return;
  }

  if (pathname === "/api/backups/refresh" && req.method === "POST") {
    await runSlowBackupCycle();
    await recordAudit(actor, "r2.refresh", "indihub-vps-backups", true, "Manual R2 & local backup refresh");
    sendJson(res, 200, { ok: true, backups: state.backups });
    return;
  }

  if (pathname === "/api/backups/run" && req.method === "POST") {
    try {
      const result = await triggerSystemdJob(runtimeConfig, "backup");
      if (result.started) {
        state = {
          ...state,
          backups: {
            ...state.backups,
            activeJob: { type: "backup", startedAt: new Date().toISOString(), actor },
          },
        };
      }
      await recordAudit(
        actor,
        "backup.run",
        "indihub-backup.service",
        true,
        result.alreadyRunning ? "Backup unit already running" : "Started indihub-backup.service",
      );
      sendJson(res, 202, { ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordAudit(actor, "backup.run", "indihub-backup.service", false, msg.slice(0, 160));
      sendJson(res, 500, { error: msg });
    }
    return;
  }

  if (pathname === "/api/backups/restore-test" && req.method === "POST") {
    try {
      const result = await triggerSystemdJob(runtimeConfig, "restore-test");
      if (result.started) {
        state = {
          ...state,
          backups: {
            ...state.backups,
            activeJob: { type: "restore-test", startedAt: new Date().toISOString(), actor },
          },
        };
      }
      await recordAudit(
        actor,
        "restore_test.run",
        "indihub-restore-test.service",
        true,
        result.alreadyRunning ? "Restore drill already running" : "Started indihub-restore-test.service",
      );
      sendJson(res, 202, { ok: true, ...result });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordAudit(actor, "restore_test.run", "indihub-restore-test.service", false, msg.slice(0, 160));
      sendJson(res, 500, { error: msg });
    }
    return;
  }

  if (pathname === "/api/security/refresh" && req.method === "POST") {
    await runSecurityCycle();
    await recordAudit(actor, "security.refresh", "host-security", true, "Manual security telemetry refresh");
    sendJson(res, 200, { ok: true, security: state.security });
    return;
  }

  if (pathname === "/api/security/csf/block" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const ip = String(body.ip ?? "");
      const comment = String(body.comment ?? "Blocked via DevOps Console");
      const out = await blockCsfIp(runtimeConfig, ip, comment);
      await runSecurityCycle();
      await recordAudit(actor, "csf.block", out.ip, true, out.output || "IP blocked via CSF");
      sendJson(res, 200, { ok: true, ip: out.ip, security: state.security });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordAudit(actor, "csf.block", "csf", false, msg.slice(0, 160));
      sendJson(res, 400, { error: msg });
    }
    return;
  }

  if (pathname === "/api/security/csf/unblock" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const ip = String(body.ip ?? "");
      const out = await unblockCsfIp(runtimeConfig, ip);
      await runSecurityCycle();
      await recordAudit(actor, "csf.unblock", out.ip, true, out.output || "IP removed from csf.deny");
      sendJson(res, 200, { ok: true, ip: out.ip, security: state.security });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordAudit(actor, "csf.unblock", "csf", false, msg.slice(0, 160));
      sendJson(res, 400, { error: msg });
    }
    return;
  }

  const restartMatch = pathname.match(/^\/api\/containers\/([^/]+)\/restart$/);
  if (restartMatch && req.method === "POST") {
    const rawName = decodeURIComponent(restartMatch[1]);
    const valid = validateContainerName(rawName);
    if (!valid) {
      sendJson(res, 403, { error: "Container is not on the DevOps restart allowlist." });
      return;
    }
    try {
      await restartDockerContainer(valid);
      await runFastCycle();
      await recordAudit(actor, "container.restart", valid, true, "Restarted via Docker socket");
      sendJson(res, 200, { ok: true, name: valid });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await recordAudit(actor, "container.restart", valid, false, msg.slice(0, 160));
      sendJson(res, 500, { error: msg });
    }
    return;
  }

  if (pathname === "/api/logs" && req.method === "GET") {
    const sourcePref = reqUrl.searchParams.get("source") || "auto";
    const container = reqUrl.searchParams.get("container") || "all";
    const search = reqUrl.searchParams.get("search") || "";
    const minutes = Number(reqUrl.searchParams.get("minutes") || 60);
    const limit = Number(reqUrl.searchParams.get("limit") || 120);

    if (sourcePref !== "docker") {
      try {
        const lines = await queryLokiLogs({ container, search, minutes, limit });
        if (lines.length > 0 || container === "all" || sourcePref === "loki") {
          sendJson(res, 200, { source: "loki", lines, lokiError: null });
          return;
        }
      } catch (err) {
        if (sourcePref === "loki" || container === "all") {
          sendJson(res, 200, {
            source: "loki",
            lines: [],
            lokiError: err instanceof Error ? err.message : "Loki unavailable",
          });
          return;
        }
      }
    }

    if (container && container !== "all") {
      try {
        const dockerLines = await fetchDockerLogs(container, limit);
        const filtered = search.trim()
          ? dockerLines.filter((l) => l.line.toLowerCase().includes(search.trim().toLowerCase()))
          : dockerLines;
        sendJson(res, 200, { source: "docker", lines: filtered.reverse(), lokiError: null });
        return;
      } catch (err) {
        sendJson(res, 400, { error: err instanceof Error ? err.message : "Docker log error" });
        return;
      }
    }

    sendJson(res, 200, {
      source: "docker",
      lines: [],
      lokiError: "Select a specific container when Loki is unavailable.",
    });
    return;
  }

  if (pathname === "/api/openapi" && req.method === "GET") {
    const catalog = await loadOpenApiCatalog(runtimeConfig.repoDir);
    sendJson(res, 200, catalog);
    return;
  }

  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { error: "API route not found" });
    return;
  }

  await serveStatic(res, pathname);
}

async function bootstrap(): Promise<void> {
  try {
    const cacheRaw = await fsp.readFile(path.join(runtimeConfig.stateDir, "r2-cache.json"), "utf8");
    const cached = JSON.parse(cacheRaw) as {
      r2Snapshots?: BackupState["r2Snapshots"];
      r2LastSyncedAt?: string | null;
      localBackups?: BackupState["localBackups"];
    };
    state.backups = {
      ...state.backups,
      r2Snapshots: cached.r2Snapshots ?? [],
      r2LastSyncedAt: cached.r2LastSyncedAt ?? null,
      localBackups: cached.localBackups ?? [],
    };
  } catch {
    // cold cache on first run
  }

  state.auditLog = await loadAuditEntries(runtimeConfig.stateDir);

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 500, { error: err instanceof Error ? err.message : "Internal server error" });
      }
    });
  });

  server.listen(PORT, HOST, () => {
    console.log(`[indihub-ops] Listening on http://${HOST}:${PORT}`);
  });

  void runFastCycle();
  void runSecurityCycle();
  void runSlowBackupCycle();

  setInterval(() => void runFastCycle(), 15_000);
  setInterval(() => void runSecurityCycle(), 30_000);
  setInterval(() => void runSlowBackupCycle(), 300_000);
  setInterval(() => {
    for (const client of sseClients) {
      if (!client.res.writableEnded) {
        client.res.write(": ping\n\n");
      }
    }
  }, 20_000);
}

void bootstrap();
