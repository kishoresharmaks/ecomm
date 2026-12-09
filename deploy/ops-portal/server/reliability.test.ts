import fsp from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { BackupState } from "../shared/types.js";
import { appendTamperEvidentAudit, loadAuditState } from "./audit.js";
import { createOpsApp, type OpsServerDeps } from "./index.js";

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

async function setupFixtureServer(overrides?: Partial<OpsServerDeps>) {
  const rootDir = await makeTempDir("indihub-ops-test-");
  const stateDir = path.join(rootDir, "state");
  const publicDir = path.join(rootDir, "public");
  const repoDir = path.join(rootDir, "repo");
  const textfileDir = path.join(rootDir, "textfile");

  await fsp.mkdir(publicDir, { recursive: true });
  await fsp.mkdir(path.join(repoDir, "docs", "architecture", "contracts"), { recursive: true });
  await fsp.mkdir(textfileDir, { recursive: true });
  await fsp.writeFile(path.join(publicDir, "index.html"), "<html><body>ops</body></html>", "utf8");
  await fsp.writeFile(
    path.join(repoDir, "docs", "architecture", "contracts", "openapi.json"),
    JSON.stringify({
      paths: {
        "/api/health": { get: { tags: ["Health"], summary: "Health endpoint" } },
      },
    }),
    "utf8",
  );

  const mockDeps: Partial<OpsServerDeps> = {
    verifyAccessRequest: async (req) => {
      if (req.headers["x-test-unauth"] === "1") {
        return { ok: false, status: 401, error: "Missing Cloudflare Access JWT assertion" };
      }
      return { ok: true, email: "krishkishoreks@gmail.com" };
    },
    verifyMutationOrigin: (req) => req.headers.origin === "https://dev-prod.1handindia.com",
    collectProbes: async () => [
      {
        id: "web-public",
        label: "Public Storefront",
        category: "public",
        target: "https://1handindia.com/",
        status: "up",
        httpStatus: 200,
        latencyMs: 25,
        sslDaysRemaining: 62,
        sslValidTo: "2027-02-10T00:00:00Z",
        detail: "HTTP 200",
        checkedAt: new Date().toISOString(),
      },
    ],
    collectHostMetrics: async () => ({
      hostname: "indihub-vps",
      uptimeSeconds: 86400,
      load1m: 0.35,
      load5m: 0.4,
      load15m: 0.38,
      cpuCores: 4,
      memTotalBytes: 8 * 1024 ** 3,
      memAvailableBytes: 5 * 1024 ** 3,
      memUsedPercent: 37.5,
      diskTotalBytes: 100 * 1024 ** 3,
      diskUsedBytes: 25 * 1024 ** 3,
      diskFreeBytes: 75 * 1024 ** 3,
      diskUsedPercent: 25,
    }),
    collectContainers: async () => [
      {
        id: "abc123def456",
        name: "indihub-api-blue",
        image: "indihub-api:prod",
        state: "running",
        statusText: "Up 2 hours (healthy)",
        health: "healthy",
        project: "indihub",
        service: "api-blue",
        createdAt: 1_800_000_000,
        restartAllowed: true,
      },
    ],
    collectSystemdUnits: async () => [
      {
        name: "indihub-ops.service",
        activeState: "active",
        subState: "running",
        nextElapse: null,
        lastTrigger: null,
      },
    ],
    collectAlerts: async () => ({ sourceStatus: "ok", error: null, items: [] }),
    collectBackupState: async (_cfg, prev: BackupState) => prev,
    collectSecurityState: async () => ({
      collectedAt: new Date().toISOString(),
      error: null,
      csfDenyList: [{ ip: "198.51.100.20", comment: "scanner" }],
      lfdRecentBlocks: [],
      sshFailures: { recentFailures24h: 0, topOffenders: [], recentLines: [] },
      listeningPorts: [],
      tlsCerts: [],
      aptSecurityUpdatesCount: 0,
      aptSecurityPackages: [],
    }),
    collectErrorLogEntries: async () => ({
      candidates: [],
      sourceMode: "loki",
      ingestError: null,
    }),
    listR2SnapshotFiles: async (_cfg, id) => ({
      snapshotId: id,
      entries: [{ path: "/var/backups/indihub/daily/stamp/postgres/indihub.dump", type: "file", size: 1024, mtime: "2026-12-09T04:00:00Z" }],
      truncated: false,
    }),
    triggerSystemdJob: async (_cfg, kind) => ({
      started: true,
      alreadyRunning: false,
      unit: kind === "backup" ? "indihub-backup.service" : "indihub-restore-test.service",
    }),
    blockCsfIp: async (_cfg, ip) => ({ ip, output: "Blocked cleanly" }),
    unblockCsfIp: async (_cfg, ip) => ({ ip, output: "Removed cleanly" }),
    restartDockerContainer: async () => undefined,
    queryLokiLogs: async () => [
      { ts: new Date().toISOString(), stream: "indihub-api-blue", line: "GET /api/health 200" },
    ],
    fetchDockerLogs: async (name) => [
      { ts: new Date().toISOString(), stream: name, line: "Fallback Docker log line" },
    ],
    ...overrides,
  };

  const app = createOpsApp({
    runtimeConfig: {
      repoDir,
      stateDir,
      textfileDir,
      execBin: "/usr/local/sbin/indihub-ops-exec",
    },
    publicDir,
    deps: mockDeps,
  });

  await app.initStateFromDisk();
  await app.runFastCycle();
  await app.runSecurityCycle();

  await new Promise<void>((resolve) => {
    app.server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = app.server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    app,
    baseUrl,
    stateDir,
    close: async () => {
      app.closeAllSse();
      await new Promise<void>((resolve) => app.server.close(() => resolve()));
    },
  };
}

describe("Tamper-evident audit log & integrity detection", () => {
  it("serializes concurrent writes with an unbroken SHA-256 chain & redacts secrets", async () => {
    const dir = await makeTempDir("indihub-audit-");
    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        appendTamperEvidentAudit(dir, {
          timestamp: new Date(1_800_000_000_000 + i * 1000).toISOString(),
          actor: "krishkishoreks@gmail.com",
          action: "csf.block",
          target: `198.51.100.${i + 10}`,
          ok: true,
          detail: `Blocked ip token=Bearer secret_${i}_abc12345`,
        }),
      ),
    );

    const state = await loadAuditState(dir);
    expect(state.integrity.status).toBe("ok");
    expect(state.integrity.chainValid).toBe(true);
    expect(state.integrity.totalRecords).toBe(6);
    expect(state.integrity.verifiedChainRecords).toBe(6);
    expect(state.integrity.corruptedLines).toBe(0);
    expect(state.entries.every((e) => !e.detail.includes("secret_"))).toBe(true);
  });

  it("detects corrupted lines and hash-chain tampering", async () => {
    const dir = await makeTempDir("indihub-audit-tamper-");
    await appendTamperEvidentAudit(dir, {
      timestamp: "2026-12-09T05:00:00.000Z",
      actor: "vsgroupstn@gmail.com",
      action: "backup.run",
      target: "indihub-backup.service",
      ok: true,
      detail: "Started backup",
    });

    const auditFile = path.join(dir, "audit.jsonl");
    await fsp.appendFile(auditFile, "{not valid json\n", "utf8");
    const degraded = await loadAuditState(dir);
    expect(degraded.integrity.status).toBe("degraded");
    expect(degraded.integrity.corruptedLines).toBe(1);

    const lines = (await fsp.readFile(auditFile, "utf8"))
      .split(/\r?\n/)
      .filter((l) => l.startsWith("{") && !l.startsWith("{not"));
    const tamperedFirst = lines[0].replace("Started backup", "Modified backup");
    await fsp.writeFile(auditFile, `${tamperedFirst}\n`, "utf8");

    const tampered = await loadAuditState(dir);
    expect(tampered.integrity.status).toBe("tampered");
    expect(tampered.integrity.chainValid).toBe(false);
  });
});

describe("API routes, security boundaries, SSE & fault-isolation reliability", () => {
  it("enforces fail-closed auth on tunneled /healthz, path traversal, method checks & malformed JSON payloads", async () => {
    const fx = await setupFixtureServer();
    try {
      const directHealth = await fetch(`${fx.baseUrl}/healthz`);
      expect(directHealth.status).toBe(200);

      const tunneledHealth = await fetch(`${fx.baseUrl}/healthz`, {
        headers: { "cf-ray": "99999-MAA", "x-test-unauth": "1" },
      });
      expect(tunneledHealth.status).toBe(401);

      const securityHeadersRes = await fetch(`${fx.baseUrl}/api/snapshot`);
      expect(securityHeadersRes.status).toBe(200);
      expect(securityHeadersRes.headers.get("x-frame-options")).toBe("DENY");
      expect(securityHeadersRes.headers.get("permissions-policy")).toContain("camera=()");
      expect(securityHeadersRes.headers.get("cross-origin-opener-policy")).toBe("same-origin");

      const badOriginPost = await fetch(`${fx.baseUrl}/api/backups/refresh`, {
        method: "POST",
        headers: { origin: "https://attacker.example" },
      });
      expect(badOriginPost.status).toBe(403);

      const badJson = await fetch(`${fx.baseUrl}/api/security/csf/block`, {
        method: "POST",
        headers: {
          origin: "https://dev-prod.1handindia.com",
          "content-type": "application/json",
        },
        body: "[1, 2, 3]",
      });
      expect(badJson.status).toBe(400);

      const hugeBody = await fetch(`${fx.baseUrl}/api/security/csf/block`, {
        method: "POST",
        headers: {
          origin: "https://dev-prod.1handindia.com",
          "content-type": "application/json",
        },
        body: JSON.stringify({ ip: "198.51.100.7", comment: "x".repeat(20_000) }),
      });
      expect(hugeBody.status).toBe(413);

      const wrongMethod = await fetch(`${fx.baseUrl}/api/snapshot`, { method: "DELETE" });
      expect(wrongMethod.status).toBe(405);

      const badSnap = await fetch(`${fx.baseUrl}/api/backups/files?snapshotId=../etc/passwd`);
      expect(badSnap.status).toBe(400);

      const staticTraversal = await fetch(`${fx.baseUrl}/../../etc/passwd`);
      expect([200, 403]).toContain(staticTraversal.status);
      expect(await staticTraversal.text()).not.toContain("root:x:");

      const malformedSyntax = await fetch(`${fx.baseUrl}/api/security/csf/block`, {
        method: "POST",
        headers: {
          origin: "https://dev-prod.1handindia.com",
          "content-type": "application/json",
        },
        body: "{bad json",
      });
      expect(malformedSyntax.status).toBe(400);

      const cmdInjRestart = await fetch(
        `${fx.baseUrl}/api/containers/${encodeURIComponent("indihub-api-blue;id")}/restart`,
        {
          method: "POST",
          headers: { origin: "https://dev-prod.1handindia.com" },
        },
      );
      expect(cmdInjRestart.status).toBe(403);

      const badRestart = await fetch(`${fx.baseUrl}/api/containers/postgres/restart`, {
        method: "POST",
        headers: { origin: "https://dev-prod.1handindia.com" },
      });
      expect(badRestart.status).toBe(403);

      const nanLogsLimit = await fetch(`${fx.baseUrl}/api/logs?limit=notanumber&minutes=bad`);
      expect(nanLogsLimit.status).toBe(200);
    } finally {
      await fx.close();
    }
  });

  it("remains reachable when Postgres, Redis, Nginx/Tunnel edge, Prometheus, Docker & Loki fail", async () => {
    const fx = await setupFixtureServer({
      collectProbes: async () => [
        {
          id: "web-public",
          label: "Public Storefront (Tunnel/Nginx)",
          category: "public",
          target: "https://1handindia.com/",
          status: "down",
          httpStatus: 502,
          latencyMs: 5000,
          sslDaysRemaining: null,
          sslValidTo: null,
          detail: "Cloudflare Tunnel / Edge 502",
          checkedAt: new Date().toISOString(),
        },
        {
          id: "postgres",
          label: "PostgreSQL",
          category: "datastore",
          target: "127.0.0.1:5432",
          status: "down",
          httpStatus: null,
          latencyMs: 2500,
          sslDaysRemaining: null,
          sslValidTo: null,
          detail: "ECONNREFUSED",
          checkedAt: new Date().toISOString(),
        },
        {
          id: "redis",
          label: "Redis",
          category: "datastore",
          target: "127.0.0.1:6379",
          status: "down",
          httpStatus: null,
          latencyMs: 2500,
          sslDaysRemaining: null,
          sslValidTo: null,
          detail: "ECONNREFUSED",
          checkedAt: new Date().toISOString(),
        },
      ],
      collectContainers: async () => [],
      collectAlerts: async () => ({
        sourceStatus: "unavailable",
        error: "connect ECONNREFUSED 127.0.0.1:9091",
        items: [],
      }),
      queryLokiLogs: async () => {
        throw new Error("Loki connection refused");
      },
      fetchDockerLogs: async (name) => [
        { ts: "2026-12-09T05:00:00.000Z", stream: name, line: "Fallback from docker socket" },
      ],
    });

    try {
      const snapRes = await fetch(`${fx.baseUrl}/api/snapshot`);
      expect(snapRes.status).toBe(200);
      const snap = (await snapRes.json()) as {
        overallStatus: string;
        alerts: { sourceStatus: string };
        containers: unknown[];
      };
      expect(snap.overallStatus).toBe("down");
      expect(snap.alerts.sourceStatus).toBe("unavailable");
      expect(snap.containers).toEqual([]);

      const fallbackLogsRes = await fetch(
        `${fx.baseUrl}/api/logs?source=auto&container=indihub-api-blue`,
      );
      expect(fallbackLogsRes.status).toBe(200);
      const fallbackLogs = (await fallbackLogsRes.json()) as {
        source: string;
        lines: Array<{ line: string }>;
      };
      expect(fallbackLogs.source).toBe("docker");
      expect(fallbackLogs.lines[0]?.line).toBe("Fallback from docker socket");
    } finally {
      await fx.close();
    }
  });

  it("prevents overlapping concurrent backup runs (409) & audits failed jobs", async () => {
    let releaseBackup: () => void = () => undefined;
    const fx = await setupFixtureServer({
      triggerSystemdJob: async (_cfg, kind) => {
        if (kind === "backup") {
          await new Promise<void>((resolve) => {
            releaseBackup = resolve;
          });
          return { started: true, alreadyRunning: false, unit: "indihub-backup.service" };
        }
        throw new Error("scratch database restore verification failed");
      },
    });

    try {
      const firstPromise = fetch(`${fx.baseUrl}/api/backups/run`, {
        method: "POST",
        headers: { origin: "https://dev-prod.1handindia.com" },
      });
      await new Promise((r) => setTimeout(r, 30));

      const conflict = await fetch(`${fx.baseUrl}/api/backups/run`, {
        method: "POST",
        headers: { origin: "https://dev-prod.1handindia.com" },
      });
      expect(conflict.status).toBe(409);

      releaseBackup();
      const first = await firstPromise;
      expect(first.status).toBe(202);

      const failedDrill = await fetch(`${fx.baseUrl}/api/backups/restore-test`, {
        method: "POST",
        headers: { origin: "https://dev-prod.1handindia.com" },
      });
      expect(failedDrill.status).toBe(500);

      const fxFailBackup = await setupFixtureServer({
        triggerSystemdJob: async () => {
          throw new Error("restic lock acquisition failed");
        },
      });
      try {
        const failedBackup = await fetch(`${fxFailBackup.baseUrl}/api/backups/run`, {
          method: "POST",
          headers: { origin: "https://dev-prod.1handindia.com" },
        });
        expect(failedBackup.status).toBe(500);
        const fbSnap = (await (await fetch(`${fxFailBackup.baseUrl}/api/snapshot`)).json()) as {
          auditLog: Array<{ action: string; ok: boolean }>;
        };
        expect(fbSnap.auditLog[0]).toMatchObject({ action: "backup.run", ok: false });
      } finally {
        await fxFailBackup.close();
      }

      const snapRes = await fetch(`${fx.baseUrl}/api/snapshot`);
      const snap = (await snapRes.json()) as {
        auditLog: Array<{ action: string; ok: boolean }>;
      };
      expect(snap.auditLog[0]).toMatchObject({ action: "restore_test.run", ok: false });
      expect(snap.auditLog[1]).toMatchObject({ action: "backup.run", ok: true });
    } finally {
      await fx.close();
    }
  });

  it("exercises all functional module routes & SSE Last-Event-ID + connection cap + disconnect cleanup", async () => {
    const fx = await setupFixtureServer();
    try {
      // All functional routes
      expect((await fetch(`${fx.baseUrl}/api/backups/files?snapshotId=latest`)).status).toBe(200);
      expect((await fetch(`${fx.baseUrl}/api/openapi`)).status).toBe(200);
      expect(
        (
          await fetch(`${fx.baseUrl}/api/security/csf/block`, {
            method: "POST",
            headers: { origin: "https://dev-prod.1handindia.com", "content-type": "application/json" },
            body: JSON.stringify({ ip: "198.51.100.77", comment: "test block" }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${fx.baseUrl}/api/security/csf/unblock`, {
            method: "POST",
            headers: { origin: "https://dev-prod.1handindia.com", "content-type": "application/json" },
            body: JSON.stringify({ ip: "198.51.100.77" }),
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await fetch(`${fx.baseUrl}/api/containers/indihub-api-blue/restart`, {
            method: "POST",
            headers: { origin: "https://dev-prod.1handindia.com" },
          })
        ).status,
      ).toBe(200);

      // SSE framing, Last-Event-ID, disconnect cleanup & per-actor limit (MAX = 5)
      const openStream = (lastId?: string) =>
        new Promise<{ req: http.ClientRequest; chunk: string }>((resolve, reject) => {
          const req = http.get(
            `${fx.baseUrl}/api/events`,
            { headers: lastId ? { "Last-Event-ID": lastId } : {} },
            (res) => {
              let buf = "";
              res.on("data", (d: Buffer) => {
                buf += d.toString("utf8");
                if (buf.includes("event: snapshot")) {
                  resolve({ req, chunk: buf });
                }
              });
            },
          );
          req.on("error", reject);
        });

      const streams: Array<{ req: http.ClientRequest; chunk: string }> = [];
      for (let i = 0; i < 5; i++) {
        streams.push(await openStream(i === 0 ? "1" : undefined));
      }
      expect(streams[0].chunk).toContain("retry: 5000");
      expect(streams[0].chunk).toContain("id: ");
      expect(fx.app.getSseCount()).toBe(5);

      const sixth = await fetch(`${fx.baseUrl}/api/events`);
      expect(sixth.status).toBe(429);

      for (const s of streams) {
        s.req.destroy();
      }
      await new Promise((r) => setTimeout(r, 60));
      expect(fx.app.getSseCount()).toBe(0);
    } finally {
      await fx.close();
    }
  });

  it("persists tracked errors on disk, syncs via /api/errors/sync, enforces CSRF on triage, and supports clear-resolved", async () => {
    const { parseRawLogToErrorCandidate } = await import("./errors.js");
    const sampleCandidate = parseRawLogToErrorCandidate({
      ts: new Date().toISOString(),
      stream: "indihub-api-green",
      line: JSON.stringify({
        level: 50,
        time: Date.now(),
        msg: "http.request.failed",
        method: "POST",
        path: "/api/orders/550e8400-e29b-41d4-a716-446655440000",
        statusCode: 500,
        requestId: "req-err-1",
        err: { name: "InternalServerErrorException", message: "Payment gateway timeout" },
      }),
    });
    expect(sampleCandidate).not.toBeNull();

    const fx = await setupFixtureServer({
      collectErrorLogEntries: async () => ({
        candidates: sampleCandidate ? [sampleCandidate] : [],
        sourceMode: "loki",
        ingestError: null,
      }),
    });

    try {
      const syncRes = await fetch(`${fx.baseUrl}/api/errors/sync`, {
        method: "POST",
        headers: { origin: "https://dev-prod.1handindia.com" },
      });
      expect(syncRes.status).toBe(200);
      const syncBody = (await syncRes.json()) as {
        summary: { openCount: number; totalTracked: number };
        issues: Array<{ id: string; status: string }>;
      };
      expect(syncBody.summary.openCount).toBe(1);
      expect(syncBody.issues).toHaveLength(1);
      const issueId = syncBody.issues[0].id;

      // Cross-origin status mutation must be rejected
      const csrfFail = await fetch(`${fx.baseUrl}/api/errors/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ id: issueId, status: "resolved" }),
      });
      expect(csrfFail.status).toBe(403);

      // Invalid status value rejected
      const badStatus = await fetch(`${fx.baseUrl}/api/errors/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "https://dev-prod.1handindia.com" },
        body: JSON.stringify({ id: issueId, status: "deleted" }),
      });
      expect(badStatus.status).toBe(400);

      // Resolve issue with operator note
      const resolveRes = await fetch(`${fx.baseUrl}/api/errors/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json", origin: "https://dev-prod.1handindia.com" },
        body: JSON.stringify({
          id: issueId,
          status: "resolved",
          note: "Fixed timeout in payment client",
        }),
      });
      expect(resolveRes.status).toBe(200);
      const resolvedJson = (await resolveRes.json()) as {
        issue: { status: string; resolvedBy: string; note: string };
        summary: { openCount: number; resolvedCount: number };
      };
      expect(resolvedJson.issue.status).toBe("resolved");
      expect(resolvedJson.issue.resolvedBy).toBe("krishkishoreks@gmail.com");
      expect(resolvedJson.issue.note).toBe("Fixed timeout in payment client");
      expect(resolvedJson.summary.openCount).toBe(0);
      expect(resolvedJson.summary.resolvedCount).toBe(1);

      // Query filtered list
      const listRes = await fetch(`${fx.baseUrl}/api/errors?status=resolved&q=Payment`);
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as { issues: Array<{ id: string }> };
      expect(listJson.issues.map((i) => i.id)).toContain(issueId);

      // Clear resolved removes archived issue cleanly
      const clearRes = await fetch(`${fx.baseUrl}/api/errors/clear-resolved`, {
        method: "POST",
        headers: { origin: "https://dev-prod.1handindia.com" },
      });
      expect(clearRes.status).toBe(200);
      const clearJson = (await clearRes.json()) as { removedCount: number; summary: { totalTracked: number } };
      expect(clearJson.removedCount).toBe(1);
      expect(clearJson.summary.totalTracked).toBe(0);
    } finally {
      await fx.close();
    }
  });
});
