import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type {
  AuditEntry,
  BackupState,
  ErrorIssueStatus,
  ErrorSummaryState,
  PortalSnapshot,
  SecurityState,
  TrackedErrorIssue,
} from "../shared/types.js";
import { sanitizeSingleLineText, validateContainerName, validateSnapshotId } from "./allowlist.js";
import { verifyAccessRequest, verifyMutationOrigin, type AccessAuthConfig } from "./auth.js";
import {
  appendAuditEntry,
  blockCsfIp,
  collectAlerts,
  collectBackupState,
  collectContainers,
  collectErrorLogEntries,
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
import {
  clearResolvedTrackedErrors,
  ingestErrorCandidates,
  loadErrorStore,
  selectRecentSnapshotErrors,
  updateTrackedErrorStatus,
} from "./errors.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const MAX_SSE_CLIENTS = 20;
const MAX_SSE_PER_ACTOR = 5;
const MAX_REPLAY_HISTORY = 25;

export interface OpsServerDeps {
  collectProbes: typeof collectProbes;
  collectHostMetrics: typeof collectHostMetrics;
  collectContainers: typeof collectContainers;
  collectSystemdUnits: typeof collectSystemdUnits;
  collectAlerts: typeof collectAlerts;
  collectBackupState: typeof collectBackupState;
  collectSecurityState: typeof collectSecurityState;
  collectErrorLogEntries: typeof collectErrorLogEntries;
  listR2SnapshotFiles: typeof listR2SnapshotFiles;
  triggerSystemdJob: typeof triggerSystemdJob;
  blockCsfIp: typeof blockCsfIp;
  unblockCsfIp: typeof unblockCsfIp;
  restartDockerContainer: typeof restartDockerContainer;
  queryLokiLogs: typeof queryLokiLogs;
  fetchDockerLogs: typeof fetchDockerLogs;
  loadOpenApiCatalog: typeof loadOpenApiCatalog;
  verifyAccessRequest: typeof verifyAccessRequest;
  verifyMutationOrigin: typeof verifyMutationOrigin;
}

const DEFAULT_DEPS: OpsServerDeps = {
  collectProbes,
  collectHostMetrics,
  collectContainers,
  collectSystemdUnits,
  collectAlerts,
  collectBackupState,
  collectSecurityState,
  collectErrorLogEntries,
  listR2SnapshotFiles,
  triggerSystemdJob,
  blockCsfIp,
  unblockCsfIp,
  restartDockerContainer,
  queryLokiLogs,
  fetchDockerLogs,
  loadOpenApiCatalog,
  verifyAccessRequest,
  verifyMutationOrigin,
};

function resolvePublicDir(): string {
  const candidateA = path.resolve(__dirname, "public");
  if (fs.existsSync(path.join(candidateA, "index.html"))) return candidateA;
  const candidateB = path.resolve(__dirname, "..", "dist", "public");
  if (fs.existsSync(path.join(candidateB, "index.html"))) return candidateB;
  return candidateA;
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

function applySecurityHeaders(res: http.ServerResponse): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("X-Robots-Tag", "noindex, nofollow, noarchive");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  );
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  if (res.writableEnded) return;
  applySecurityHeaders(res);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

class PayloadTooLargeError extends Error {}
class InvalidJsonError extends Error {}

async function readJsonBody(
  req: http.IncomingMessage,
  maxBytes = 16_384,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError("Request body exceeds 16 KiB limit");
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new InvalidJsonError("Malformed JSON payload");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new InvalidJsonError("Request body must be a JSON object");
  }
  return parsed as Record<string, unknown>;
}

async function ensureEmptyOrSmallBody(req: http.IncomingMessage, maxBytes = 4096): Promise<void> {
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      throw new PayloadTooLargeError("Unexpectedly large body on empty action endpoint");
    }
  }
}

function isDirectLoopbackHealthCheck(req: http.IncomingMessage): boolean {
  const addr = req.socket?.remoteAddress || "";
  const loopbackSocket = addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
  if (!loopbackSocket) return false;
  // Requests forwarded by Cloudflare Tunnel / Nginx carry proxy headers and must authenticate
  if (
    req.headers["cf-ray"] ||
    req.headers["cf-connecting-ip"] ||
    req.headers["x-forwarded-for"] ||
    req.headers["cf-access-jwt-assertion"]
  ) {
    return false;
  }
  return true;
}

export function createOpsApp(options?: {
  runtimeConfig?: RuntimeConfig;
  authConfig?: AccessAuthConfig;
  publicDir?: string;
  deps?: Partial<OpsServerDeps>;
}) {
  const runtimeConfig: RuntimeConfig = options?.runtimeConfig ?? {
    repoDir: process.env.OPS_REPO_DIR || "/var/www/indihub",
    stateDir: process.env.OPS_STATE_DIR || "/var/www/indihub/shared/ops-portal",
    textfileDir: process.env.OPS_TEXTFILE_DIR || "/var/www/indihub/shared/monitoring/textfile",
    execBin: process.env.OPS_EXEC_BIN || "/usr/local/sbin/indihub-ops-exec",
  };

  const authConfig: AccessAuthConfig = options?.authConfig ?? {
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

  const deps: OpsServerDeps = { ...DEFAULT_DEPS, ...(options?.deps ?? {}) };
  const publicDir = options?.publicDir ?? resolvePublicDir();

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
    r2RestoreSizeBytes: null,
    r2FileCount: null,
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

  const initialErrorsSummary: ErrorSummaryState = {
    totalTracked: 0,
    openCount: 0,
    acknowledgedCount: 0,
    resolvedCount: 0,
    ignoredCount: 0,
    criticalOpenCount: 0,
    last24hOccurrences: 0,
    lastIngestedAt: null,
    sourceMode: "idle",
    ingestError: null,
  };

  let lastErrorIngestMs: number | null = null;
  let storedIssues: TrackedErrorIssue[] = [];

  let eventSeq = 1;
  let state: PortalSnapshot = {
    eventId: eventSeq,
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
    auditIntegrity: {
      status: "ok",
      totalRecords: 0,
      verifiedChainRecords: 0,
      corruptedLines: 0,
      chainValid: true,
      lastHash: null,
    },
    errorsSummary: initialErrorsSummary,
    recentErrors: [],
    syncStatus: {
      probesLastAt: null,
      securityLastAt: null,
      r2LastAt: null,
      errorsLastAt: null,
    },
  };

  const replayHistory: Array<{ id: number; snapshot: PortalSnapshot }> = [];
  const sseClients = new Set<{ res: http.ServerResponse; email: string }>();
  const inFlightMutations = new Set<string>();

  function writeSseFrame(
    res: http.ServerResponse,
    id: number,
    eventName: string,
    payload: PortalSnapshot,
  ): boolean {
    if (res.writableEnded || res.destroyed) return false;
    try {
      res.write(`id: ${id}\nevent: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
      return true;
    } catch {
      return false;
    }
  }

  function broadcastSnapshot(): void {
    eventSeq += 1;
    state = { ...state, eventId: eventSeq };
    replayHistory.push({ id: eventSeq, snapshot: state });
    while (replayHistory.length > MAX_REPLAY_HISTORY) {
      replayHistory.shift();
    }

    for (const client of sseClients) {
      const view: PortalSnapshot = { ...state, userEmail: client.email };
      if (!writeSseFrame(client.res, eventSeq, "snapshot", view)) {
        sseClients.delete(client);
      }
    }
  }

  let fastSyncRunning = false;
  async function runFastCycle(): Promise<void> {
    if (fastSyncRunning) return;
    fastSyncRunning = true;
    try {
      const [probes, host, containers, systemdUnits, alerts, backups] = await Promise.all([
        deps.collectProbes(),
        deps.collectHostMetrics(),
        deps.collectContainers(),
        deps.collectSystemdUnits(),
        deps.collectAlerts(),
        deps.collectBackupState(runtimeConfig, state.backups, false),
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
      const security = await deps.collectSecurityState(runtimeConfig);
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
      const backups = await deps.collectBackupState(runtimeConfig, state.backups, true);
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

  let errorSyncRunning = false;
  async function runErrorSyncCycle(): Promise<void> {
    if (errorSyncRunning) return;
    errorSyncRunning = true;
    try {
      const collected = await deps.collectErrorLogEntries({
        sinceMs: lastErrorIngestMs,
        containers: state.containers,
        probes: state.probes,
        backups: state.backups,
      });
      const updated = await ingestErrorCandidates(runtimeConfig.stateDir, collected.candidates, {
        sourceMode: collected.sourceMode,
        ingestError: collected.ingestError,
      });
      lastErrorIngestMs = updated.lastIngestedMs;
      storedIssues = updated.issues;
      state = {
        ...state,
        generatedAt: new Date().toISOString(),
        errorsSummary: updated.summary,
        recentErrors: selectRecentSnapshotErrors(updated.issues, 15),
        syncStatus: {
          ...state.syncStatus,
          errorsLastAt: updated.summary.lastIngestedAt,
        },
      };
      broadcastSnapshot();
    } finally {
      errorSyncRunning = false;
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
    const loaded = await appendAuditEntry(runtimeConfig.stateDir, entry);
    state = {
      ...state,
      auditLog: loaded.entries,
      auditIntegrity: loaded.integrity,
    };
    broadcastSnapshot();
  }

  async function serveStatic(res: http.ServerResponse, pathname: string): Promise<void> {
    const clean = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
    const resolved = path.resolve(publicDir, clean);
    const publicRoot = path.resolve(publicDir);

    if (
      !resolved.startsWith(publicRoot + path.sep) &&
      resolved !== path.join(publicRoot, "index.html")
    ) {
      sendJson(res, 403, { error: "Forbidden" });
      return;
    }

    let fileToServe = resolved;
    try {
      const st = await fsp.stat(fileToServe);
      if (st.isDirectory()) {
        fileToServe = path.join(publicRoot, "index.html");
      }
    } catch {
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

  async function runExclusiveMutation(
    key: string,
    res: http.ServerResponse,
    fn: () => Promise<void>,
  ): Promise<void> {
    if (inFlightMutations.has(key)) {
      sendJson(res, 409, {
        error: `Operation "${key}" is already in progress. Wait for completion before retrying.`,
      });
      return;
    }
    inFlightMutations.add(key);
    try {
      await fn();
    } finally {
      inFlightMutations.delete(key);
    }
  }

  async function handleRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    let reqUrl: URL;
    try {
      reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    } catch {
      sendJson(res, 400, { error: "Malformed request URL" });
      return;
    }
    const pathname = reqUrl.pathname;
    const method = req.method || "GET";

    if (pathname === "/healthz" && method === "GET" && isDirectLoopbackHealthCheck(req)) {
      sendJson(res, 200, {
        ok: true,
        service: "indihub-ops-portal",
        overallStatus: state.overallStatus,
      });
      return;
    }

    const authResult = await deps.verifyAccessRequest(req, authConfig);
    if (!authResult.ok) {
      sendJson(res, authResult.status, { error: authResult.error });
      return;
    }
    const actor = authResult.email;

    if (pathname === "/healthz" && method === "GET") {
      sendJson(res, 200, {
        ok: true,
        service: "indihub-ops-portal",
        uptimeSec: Math.floor(process.uptime()),
        overallStatus: state.overallStatus,
        eventId: state.eventId,
      });
      return;
    }

    if (method !== "GET" && method !== "HEAD" && method !== "POST") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    if (method === "POST" && !deps.verifyMutationOrigin(req, authConfig)) {
      sendJson(res, 403, { error: "Forbidden cross-origin mutation request." });
      return;
    }

    if (pathname === "/api/snapshot") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      sendJson(res, 200, { ...state, userEmail: actor });
      return;
    }

    if (pathname === "/api/events") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      if (sseClients.size >= MAX_SSE_CLIENTS) {
        sendJson(res, 429, { error: "Too many active SSE sessions." });
        return;
      }
      let actorCount = 0;
      for (const c of sseClients) {
        if (c.email === actor) actorCount++;
      }
      if (actorCount >= MAX_SSE_PER_ACTOR) {
        sendJson(res, 429, { error: "Per-operator SSE connection limit exceeded." });
        return;
      }

      applySecurityHeaders(res);
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      res.write("retry: 5000\n\n");

      const client = { res, email: actor };
      sseClients.add(client);

      const lastIdHeader = req.headers["last-event-id"];
      const parsedLastId =
        typeof lastIdHeader === "string" && /^\d+$/.test(lastIdHeader.trim())
          ? Number(lastIdHeader.trim())
          : null;

      if (parsedLastId !== null) {
        const missed = replayHistory.filter((item) => item.id > parsedLastId);
        if (missed.length > 0) {
          const latestMissed = missed[missed.length - 1];
          writeSseFrame(res, latestMissed.id, "snapshot", {
            ...latestMissed.snapshot,
            userEmail: actor,
          });
        } else {
          writeSseFrame(res, eventSeq, "snapshot", { ...state, userEmail: actor });
        }
      } else {
        writeSseFrame(res, eventSeq, "snapshot", { ...state, userEmail: actor });
      }

      const cleanup = () => {
        sseClients.delete(client);
      };
      req.on("close", cleanup);
      res.on("close", cleanup);
      res.on("error", cleanup);
      return;
    }

    if (pathname === "/api/backups/files") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      const snapshotId = reqUrl.searchParams.get("snapshotId") || "latest";
      if (!validateSnapshotId(snapshotId)) {
        sendJson(res, 400, { error: "Invalid snapshotId parameter." });
        return;
      }
      try {
        const result = await deps.listR2SnapshotFiles(runtimeConfig, snapshotId);
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 502, {
          error: sanitizeSingleLineText(err instanceof Error ? err.message : "Failed to list R2 snapshot", 180),
        });
      }
      return;
    }

    if (pathname === "/api/backups/refresh" && method === "POST") {
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }
      await runExclusiveMutation("backups:refresh", res, async () => {
        await runSlowBackupCycle();
        await recordAudit(
          actor,
          "r2.refresh",
          "indihub-vps-backups",
          true,
          "Manual R2 & local backup refresh",
        );
        sendJson(res, 200, { ok: true, backups: state.backups });
      });
      return;
    }

    if (pathname === "/api/backups/run" && method === "POST") {
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }
      await runExclusiveMutation("backups:run", res, async () => {
        try {
          const result = await deps.triggerSystemdJob(runtimeConfig, "backup");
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
            result.alreadyRunning
              ? "Backup unit already running"
              : "Started indihub-backup.service",
          );
          sendJson(res, 202, { ok: true, ...result });
        } catch (err) {
          const msg = sanitizeSingleLineText(err instanceof Error ? err.message : String(err), 160);
          await recordAudit(actor, "backup.run", "indihub-backup.service", false, msg);
          sendJson(res, 500, { error: msg });
        }
      });
      return;
    }

    if (pathname === "/api/backups/restore-test" && method === "POST") {
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }
      await runExclusiveMutation("backups:restore-test", res, async () => {
        try {
          const result = await deps.triggerSystemdJob(runtimeConfig, "restore-test");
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
            result.alreadyRunning
              ? "Restore drill already running"
              : "Started indihub-restore-test.service",
          );
          sendJson(res, 202, { ok: true, ...result });
        } catch (err) {
          const msg = sanitizeSingleLineText(err instanceof Error ? err.message : String(err), 160);
          await recordAudit(actor, "restore_test.run", "indihub-restore-test.service", false, msg);
          sendJson(res, 500, { error: msg });
        }
      });
      return;
    }

    if (pathname === "/api/security/refresh" && method === "POST") {
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }
      await runExclusiveMutation("security:refresh", res, async () => {
        await runSecurityCycle();
        await recordAudit(
          actor,
          "security.refresh",
          "host-security",
          true,
          "Manual security telemetry refresh",
        );
        sendJson(res, 200, { ok: true, security: state.security });
      });
      return;
    }

    if (pathname === "/api/security/csf/block" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err instanceof PayloadTooLargeError ? 413 : 400;
        sendJson(res, status, { error: err instanceof Error ? err.message : "Invalid body" });
        return;
      }
      if (typeof body.ip !== "string" || !body.ip.trim()) {
        sendJson(res, 400, { error: "Field 'ip' must be a non-empty string." });
        return;
      }
      const ip = body.ip;
      const comment = typeof body.comment === "string" ? body.comment : "Blocked via DevOps Console";

      await runExclusiveMutation("csf:mutate", res, async () => {
        try {
          const out = await deps.blockCsfIp(runtimeConfig, ip, comment);
          await runSecurityCycle();
          await recordAudit(actor, "csf.block", out.ip, true, out.output || "IP blocked via CSF");
          sendJson(res, 200, { ok: true, ip: out.ip, security: state.security });
        } catch (err) {
          const msg = sanitizeSingleLineText(err instanceof Error ? err.message : String(err), 160);
          await recordAudit(actor, "csf.block", sanitizeSingleLineText(ip, 60), false, msg);
          sendJson(res, 400, { error: msg });
        }
      });
      return;
    }

    if (pathname === "/api/security/csf/unblock" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err instanceof PayloadTooLargeError ? 413 : 400;
        sendJson(res, status, { error: err instanceof Error ? err.message : "Invalid body" });
        return;
      }
      if (typeof body.ip !== "string" || !body.ip.trim()) {
        sendJson(res, 400, { error: "Field 'ip' must be a non-empty string." });
        return;
      }
      const ip = body.ip;

      await runExclusiveMutation("csf:mutate", res, async () => {
        try {
          const out = await deps.unblockCsfIp(runtimeConfig, ip);
          await runSecurityCycle();
          await recordAudit(
            actor,
            "csf.unblock",
            out.ip,
            true,
            out.output || "IP removed from csf.deny",
          );
          sendJson(res, 200, { ok: true, ip: out.ip, security: state.security });
        } catch (err) {
          const msg = sanitizeSingleLineText(err instanceof Error ? err.message : String(err), 160);
          await recordAudit(actor, "csf.unblock", sanitizeSingleLineText(ip, 60), false, msg);
          sendJson(res, 400, { error: msg });
        }
      });
      return;
    }

    const restartMatch = pathname.match(/^\/api\/containers\/([^/]+)\/restart$/);
    if (restartMatch && method === "POST") {
      let rawName: string;
      try {
        rawName = decodeURIComponent(restartMatch[1]);
      } catch {
        sendJson(res, 400, { error: "Malformed container parameter." });
        return;
      }
      const valid = validateContainerName(rawName);
      if (!valid) {
        sendJson(res, 403, { error: "Container is not on the DevOps restart allowlist." });
        return;
      }
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }

      await runExclusiveMutation(`container:${valid}`, res, async () => {
        try {
          await deps.restartDockerContainer(valid);
          await runFastCycle();
          await recordAudit(actor, "container.restart", valid, true, "Restarted via Docker socket");
          sendJson(res, 200, { ok: true, name: valid });
        } catch (err) {
          const msg = sanitizeSingleLineText(err instanceof Error ? err.message : String(err), 160);
          await recordAudit(actor, "container.restart", valid, false, msg);
          sendJson(res, 500, { error: msg });
        }
      });
      return;
    }

    if (pathname === "/api/logs") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      const sourcePref = reqUrl.searchParams.get("source") || "auto";
      if (sourcePref !== "auto" && sourcePref !== "loki" && sourcePref !== "docker") {
        sendJson(res, 400, { error: "Invalid log source parameter." });
        return;
      }
      const container = reqUrl.searchParams.get("container") || "all";
      if (container !== "all" && !validateContainerName(container)) {
        sendJson(res, 400, { error: "Invalid container filter." });
        return;
      }
      const search = reqUrl.searchParams.get("search") || "";
      const rawMinutes = Number(reqUrl.searchParams.get("minutes") || 60);
      const rawLimit = Number(reqUrl.searchParams.get("limit") || 120);
      const minutes = Number.isFinite(rawMinutes)
        ? Math.min(Math.max(Math.floor(rawMinutes), 5), 1440)
        : 60;
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.floor(rawLimit), 10), 250)
        : 120;

      if (sourcePref !== "docker") {
        try {
          const lines = await deps.queryLokiLogs({ container, search, minutes, limit });
          if (lines.length > 0 || container === "all" || sourcePref === "loki") {
            sendJson(res, 200, { source: "loki", lines, lokiError: null });
            return;
          }
        } catch (err) {
          if (sourcePref === "loki" || container === "all") {
            sendJson(res, 200, {
              source: "loki",
              lines: [],
              lokiError: sanitizeSingleLineText(
                err instanceof Error ? err.message : "Loki unavailable",
                140,
              ),
            });
            return;
          }
        }
      }

      if (container && container !== "all") {
        try {
          const dockerLines = await deps.fetchDockerLogs(container, limit);
          const filtered = search.trim()
            ? dockerLines.filter((l) => l.line.toLowerCase().includes(search.trim().toLowerCase()))
            : dockerLines;
          sendJson(res, 200, { source: "docker", lines: filtered.reverse(), lokiError: null });
          return;
        } catch (err) {
          sendJson(res, 400, {
            error: sanitizeSingleLineText(
              err instanceof Error ? err.message : "Docker log error",
              160,
            ),
          });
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

    if (pathname === "/api/openapi") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      const catalog = await deps.loadOpenApiCatalog(runtimeConfig.repoDir);
      sendJson(res, 200, catalog);
      return;
    }

    if (pathname === "/api/errors") {
      if (method !== "GET") {
        sendJson(res, 405, { error: "Method not allowed" });
        return;
      }
      const statusFilter = reqUrl.searchParams.get("status") || "all";
      const sevFilter = reqUrl.searchParams.get("severity") || "all";
      const sourceFilter = (reqUrl.searchParams.get("source") || "all").trim().toLowerCase();
      const q = (reqUrl.searchParams.get("q") || "").trim().toLowerCase();
      const rawLimit = Number(reqUrl.searchParams.get("limit") || 150);
      const limit = Number.isFinite(rawLimit)
        ? Math.min(Math.max(Math.floor(rawLimit), 10), 300)
        : 150;

      if (!["all", "open", "acknowledged", "resolved", "ignored"].includes(statusFilter)) {
        sendJson(res, 400, { error: "Invalid error status filter." });
        return;
      }
      if (!["all", "critical", "error", "warn"].includes(sevFilter)) {
        sendJson(res, 400, { error: "Invalid error severity filter." });
        return;
      }

      const filtered = storedIssues.filter((issue) => {
        if (statusFilter !== "all" && issue.status !== statusFilter) return false;
        if (sevFilter !== "all" && issue.severity !== sevFilter) return false;
        if (
          sourceFilter !== "all" &&
          issue.service.toLowerCase() !== sourceFilter &&
          !issue.sources.some((s) => s.toLowerCase() === sourceFilter) &&
          issue.category.toLowerCase() !== sourceFilter
        ) {
          return false;
        }
        if (q) {
          const hay = [
            issue.id,
            issue.title,
            issue.message,
            issue.errorName ?? "",
            issue.path ?? "",
            issue.service,
            issue.note ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      sendJson(res, 200, {
        summary: state.errorsSummary,
        filteredTotal: filtered.length,
        issues: filtered.slice(0, limit),
      });
      return;
    }

    if (pathname === "/api/errors/sync" && method === "POST") {
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }
      await runExclusiveMutation("errors:sync", res, async () => {
        await runErrorSyncCycle();
        await recordAudit(
          actor,
          "errors.sync",
          state.errorsSummary.sourceMode,
          true,
          `Tracked issues: ${state.errorsSummary.openCount} open / ${state.errorsSummary.totalTracked} total`,
        );
        sendJson(res, 200, {
          ok: true,
          summary: state.errorsSummary,
          issues: storedIssues.slice(0, 150),
        });
      });
      return;
    }

    if (pathname === "/api/errors/status" && method === "POST") {
      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const status = err instanceof PayloadTooLargeError ? 413 : 400;
        sendJson(res, status, { error: err instanceof Error ? err.message : "Invalid body" });
        return;
      }
      const id = typeof body.id === "string" ? body.id.trim() : "";
      if (!/^[a-f0-9]{8,64}$/i.test(id)) {
        sendJson(res, 400, { error: "Field 'id' must be a valid hex issue identifier." });
        return;
      }
      const nextStatus = typeof body.status === "string" ? body.status.trim() : "";
      if (!["open", "acknowledged", "resolved", "ignored"].includes(nextStatus)) {
        sendJson(res, 400, {
          error: "Field 'status' must be one of: open, acknowledged, resolved, ignored.",
        });
        return;
      }
      const note = typeof body.note === "string" ? body.note : undefined;

      await runExclusiveMutation("errors:mutate", res, async () => {
        const result = await updateTrackedErrorStatus(runtimeConfig.stateDir, {
          id,
          status: nextStatus as ErrorIssueStatus,
          actor,
          note,
        });
        if (!result) {
          sendJson(res, 404, { error: "Tracked error issue not found." });
          return;
        }
        lastErrorIngestMs = result.snapshot.lastIngestedMs;
        storedIssues = result.snapshot.issues;
        state = {
          ...state,
          generatedAt: new Date().toISOString(),
          errorsSummary: result.snapshot.summary,
          recentErrors: selectRecentSnapshotErrors(result.snapshot.issues, 15),
        };
        await recordAudit(
          actor,
          "error.status",
          result.issue.id,
          true,
          `Marked ${result.issue.status}${result.issue.note ? ` (${result.issue.note.slice(0, 60)})` : ""}`,
        );
        sendJson(res, 200, {
          ok: true,
          issue: result.issue,
          summary: result.snapshot.summary,
        });
      });
      return;
    }

    if (pathname === "/api/errors/clear-resolved" && method === "POST") {
      try {
        await ensureEmptyOrSmallBody(req);
      } catch (err) {
        if (err instanceof PayloadTooLargeError) {
          sendJson(res, 413, { error: err.message });
          return;
        }
        throw err;
      }
      await runExclusiveMutation("errors:clear", res, async () => {
        const cleared = await clearResolvedTrackedErrors(runtimeConfig.stateDir);
        storedIssues = cleared.snapshot.issues;
        lastErrorIngestMs = cleared.snapshot.lastIngestedMs;
        state = {
          ...state,
          generatedAt: new Date().toISOString(),
          errorsSummary: cleared.snapshot.summary,
          recentErrors: selectRecentSnapshotErrors(cleared.snapshot.issues, 15),
        };
        await recordAudit(
          actor,
          "errors.clear_resolved",
          "errors.json",
          true,
          `Purged ${cleared.removedCount} resolved/ignored tracked issues`,
        );
        sendJson(res, 200, {
          ok: true,
          removedCount: cleared.removedCount,
          summary: cleared.snapshot.summary,
        });
      });
      return;
    }

    if (pathname.startsWith("/api/")) {
      sendJson(res, 404, { error: "API route not found" });
      return;
    }

    if (method !== "GET" && method !== "HEAD") {
      sendJson(res, 405, { error: "Method not allowed" });
      return;
    }

    await serveStatic(res, pathname);
  }

  async function initStateFromDisk(): Promise<void> {
    try {
      const cacheRaw = await fsp.readFile(path.join(runtimeConfig.stateDir, "r2-cache.json"), "utf8");
      const cached = JSON.parse(cacheRaw) as {
        r2Snapshots?: BackupState["r2Snapshots"];
        r2LastSyncedAt?: string | null;
        r2RestoreSizeBytes?: number | null;
        r2FileCount?: number | null;
        localBackups?: BackupState["localBackups"];
      };
      state.backups = {
        ...state.backups,
        r2Snapshots: cached.r2Snapshots ?? [],
        r2LastSyncedAt: cached.r2LastSyncedAt ?? null,
        r2RestoreSizeBytes: cached.r2RestoreSizeBytes ?? null,
        r2FileCount: cached.r2FileCount ?? null,
        localBackups: cached.localBackups ?? [],
      };
    } catch {
      // cold cache on first run
    }

    const loaded = await loadAuditEntries(runtimeConfig.stateDir);
    const errorStore = await loadErrorStore(runtimeConfig.stateDir);
    storedIssues = errorStore.issues;
    lastErrorIngestMs = errorStore.lastIngestedMs;
    state = {
      ...state,
      auditLog: loaded.entries,
      auditIntegrity: loaded.integrity,
      errorsSummary: errorStore.summary,
      recentErrors: selectRecentSnapshotErrors(errorStore.issues, 15),
      syncStatus: {
        ...state.syncStatus,
        errorsLastAt: errorStore.summary.lastIngestedAt,
      },
    };
  }

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((err) => {
      if (!res.headersSent) {
        sendJson(res, 500, {
          error: sanitizeSingleLineText(
            err instanceof Error ? err.message : "Internal server error",
            160,
          ),
        });
      }
    });
  });

  function closeAllSse(): void {
    for (const client of sseClients) {
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  }

  return {
    server,
    getState: () => state,
    initStateFromDisk,
    runFastCycle,
    runSecurityCycle,
    runSlowBackupCycle,
    runErrorSyncCycle,
    heartbeatSse: () => {
      for (const client of sseClients) {
        if (client.res.writableEnded || client.res.destroyed) {
          sseClients.delete(client);
          continue;
        }
        try {
          client.res.write(": ping\n\n");
        } catch {
          sseClients.delete(client);
        }
      }
    },
    closeAllSse,
    getSseCount: () => sseClients.size,
  };
}

export async function startOpsServer(): Promise<void> {
  const host = process.env.OPS_HOST || "127.0.0.1";
  const port = Number(process.env.OPS_PORT || 3500);
  const app = createOpsApp();

  await app.initStateFromDisk();

  app.server.listen(port, host, () => {
    console.log(`[indihub-ops] Listening on http://${host}:${port}`);
  });

  void app.runFastCycle().then(() => app.runErrorSyncCycle());
  void app.runSecurityCycle();
  void app.runSlowBackupCycle();

  const fastTimer = setInterval(() => void app.runFastCycle(), 15_000);
  const secTimer = setInterval(() => void app.runSecurityCycle(), 30_000);
  const errorTimer = setInterval(() => void app.runErrorSyncCycle(), 30_000);
  const r2Timer = setInterval(() => void app.runSlowBackupCycle(), 300_000);
  const pingTimer = setInterval(() => app.heartbeatSse(), 20_000);

  const shutdown = (sig: string) => {
    console.log(`[indihub-ops] Received ${sig}, shutting down gracefully...`);
    clearInterval(fastTimer);
    clearInterval(secTimer);
    clearInterval(errorTimer);
    clearInterval(r2Timer);
    clearInterval(pingTimer);
    app.closeAllSse();
    app.server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };

  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint && !process.env.VITEST) {
  void startOpsServer();
}
