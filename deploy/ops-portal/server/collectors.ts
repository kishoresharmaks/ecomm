import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { promisify } from "node:util";
import type {
  AlertRuleItem,
  AuditEntry,
  AuditIntegrityState,
  BackupMetricsState,
  BackupState,
  ContainerItem,
  ErrorSummaryState,
  HealthStatus,
  HostMetrics,
  LocalBackupItem,
  OpenApiEndpointItem,
  ProbeItem,
  R2SnapshotItem,
  SecurityState,
  SystemdUnitItem,
} from "../shared/types.js";
import {
  parseAuthLog,
  parseCsfDeny,
  parseLfdLog,
  parseOpenApiSpec,
  parsePromTextfile,
  parseSsPorts,
  redactSecrets,
  sanitizeSingleLineText,
  validateBlockIp,
  validateContainerName,
  validateSnapshotId,
  validateUnblockIp,
} from "./allowlist.js";
import { appendTamperEvidentAudit, loadAuditState } from "./audit.js";
import {
  computeEventKey,
  parseRawLogToErrorCandidate,
  type ErrorCandidate,
} from "./errors.js";

const execFileAsync = promisify(execFile);

export interface RuntimeConfig {
  repoDir: string;
  stateDir: string;
  textfileDir: string;
  execBin: string;
}

interface ProbeTarget {
  id: string;
  label: string;
  category: ProbeItem["category"];
  kind: "http" | "tcp";
  url?: string;
  host?: string;
  port?: number;
  allowSelfSignedLoopback?: boolean;
}

const PROBE_TARGETS: ProbeTarget[] = [
  {
    id: "web-public",
    label: "Public Storefront (1handindia.com)",
    category: "public",
    kind: "http",
    url: "https://1handindia.com/",
  },
  {
    id: "api-public",
    label: "Public API Ready (api.1handindia.com)",
    category: "public",
    kind: "http",
    url: "https://api.1handindia.com/api/health/ready",
  },
  {
    id: "api-local-gw",
    label: "Nginx API Upstream (127.0.0.1:4099)",
    category: "internal",
    kind: "http",
    url: "http://127.0.0.1:4099/api/health",
  },
  {
    id: "grafana",
    label: "Grafana (127.0.0.1:3040)",
    category: "ops",
    kind: "http",
    url: "http://127.0.0.1:3040/api/health",
  },
  {
    id: "prometheus",
    label: "Prometheus (127.0.0.1:9091)",
    category: "ops",
    kind: "http",
    url: "http://127.0.0.1:9091/-/ready",
  },
  {
    id: "loki",
    label: "Loki Log Engine (127.0.0.1:3100)",
    category: "ops",
    kind: "http",
    url: "http://127.0.0.1:3100/ready",
  },
  {
    id: "portainer",
    label: "Portainer CE (127.0.0.1:9443)",
    category: "ops",
    kind: "http",
    url: "https://127.0.0.1:9443/api/system/status",
    allowSelfSignedLoopback: true,
  },
  {
    id: "postgres",
    label: "PostgreSQL (127.0.0.1:5432)",
    category: "datastore",
    kind: "tcp",
    host: "127.0.0.1",
    port: 5432,
  },
  {
    id: "redis",
    label: "Redis Cache (127.0.0.1:6379)",
    category: "datastore",
    kind: "tcp",
    host: "127.0.0.1",
    port: 6379,
  },
];

const SYSTEMD_UNITS = [
  "indihub-ops.service",
  "indihub-backup.timer",
  "indihub-backup.service",
  "indihub-restore-test.timer",
  "indihub-restore-test.service",
  "nginx.service",
  "cloudflared.service",
  "postgresql.service",
  "docker.service",
  "csf.service",
  "lfd.service",
  "unattended-upgrades.service",
];

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

async function execOpsHelper(
  execBin: string,
  args: string[],
  timeoutMs = 30_000,
): Promise<string> {
  const { stdout } = await execFileAsync("sudo", ["-n", execBin, ...args], {
    timeout: timeoutMs,
    maxBuffer: 4 * 1024 * 1024,
  });
  return stdout;
}

function inspectTlsCertExpiry(
  hostname: string,
  port = 443,
): Promise<{ daysRemaining: number | null; validTo: string | null }> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: hostname,
        port,
        servername: hostname,
        timeout: 4000,
      },
      () => {
        try {
          const cert = socket.getPeerCertificate();
          if (cert && cert.valid_to) {
            const expMs = Date.parse(cert.valid_to);
            if (Number.isFinite(expMs)) {
              const daysRemaining = Number(((expMs - Date.now()) / 86_400_000).toFixed(1));
              socket.end();
              resolve({ daysRemaining, validTo: new Date(expMs).toISOString() });
              return;
            }
          }
        } catch {
          // ignore
        }
        socket.end();
        resolve({ daysRemaining: null, validTo: null });
      },
    );
    socket.on("error", () => resolve({ daysRemaining: null, validTo: null }));
    socket.on("timeout", () => {
      socket.destroy();
      resolve({ daysRemaining: null, validTo: null });
    });
  });
}

function probeHttp(target: ProbeTarget): Promise<ProbeItem> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const targetUrl = new URL(target.url ?? "http://127.0.0.1");
  const isHttps = targetUrl.protocol === "https:";
  const client = isHttps ? https : http;

  return new Promise((resolve) => {
    const req = client.request(
      targetUrl,
      {
        method: "GET",
        timeout: 5000,
        rejectUnauthorized: target.allowSelfSignedLoopback ? false : true,
        headers: {
          "User-Agent": "indihub-ops-probe/1.0",
          Accept: "application/json,text/plain,*/*",
        },
      },
      async (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => {
          if (chunks.length < 8) chunks.push(chunk);
        });
        res.on("end", async () => {
          const latencyMs = Date.now() - start;
          const status = res.statusCode ?? 0;
          const up = status >= 200 && status < 400;
          let probeStatus: HealthStatus = up ? "up" : status >= 500 ? "down" : "degraded";
          let sslDaysRemaining: number | null = null;
          let sslValidTo: string | null = null;

          if (isHttps && !target.allowSelfSignedLoopback) {
            const certInfo = await inspectTlsCertExpiry(
              targetUrl.hostname,
              Number(targetUrl.port || 443),
            );
            sslDaysRemaining = certInfo.daysRemaining;
            sslValidTo = certInfo.validTo;
            if (sslDaysRemaining !== null && sslDaysRemaining < 14 && probeStatus === "up") {
              probeStatus = "degraded";
            }
          }

          const bodySnippet = sanitizeSingleLineText(Buffer.concat(chunks).toString("utf8"), 120);

          resolve({
            id: target.id,
            label: target.label,
            category: target.category,
            target: target.url ?? "",
            status: probeStatus,
            httpStatus: status,
            latencyMs,
            sslDaysRemaining,
            sslValidTo,
            detail: `HTTP ${status}${bodySnippet ? ` · ${bodySnippet}` : ""}`,
            checkedAt,
          });
        });
      },
    );

    req.on("timeout", () => {
      req.destroy(new Error("Request timed out (5000ms)"));
    });

    req.on("error", (err) => {
      resolve({
        id: target.id,
        label: target.label,
        category: target.category,
        target: target.url ?? "",
        status: "down",
        httpStatus: null,
        latencyMs: Date.now() - start,
        sslDaysRemaining: null,
        sslValidTo: null,
        detail: sanitizeSingleLineText(errorMessage(err), 140),
        checkedAt,
      });
    });

    req.end();
  });
}

function probeTcp(target: ProbeTarget): Promise<ProbeItem> {
  const start = Date.now();
  const checkedAt = new Date().toISOString();
  const host = target.host ?? "127.0.0.1";
  const port = target.port ?? 0;

  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: 2500 }, () => {
      const latencyMs = Date.now() - start;
      socket.end();
      resolve({
        id: target.id,
        label: target.label,
        category: target.category,
        target: `${host}:${port}`,
        status: "up",
        httpStatus: null,
        latencyMs,
        sslDaysRemaining: null,
        sslValidTo: null,
        detail: `TCP connected in ${latencyMs}ms`,
        checkedAt,
      });
    });

    socket.on("timeout", () => {
      socket.destroy(new Error("TCP connect timed out (2500ms)"));
    });

    socket.on("error", (err) => {
      resolve({
        id: target.id,
        label: target.label,
        category: target.category,
        target: `${host}:${port}`,
        status: "down",
        httpStatus: null,
        latencyMs: Date.now() - start,
        sslDaysRemaining: null,
        sslValidTo: null,
        detail: sanitizeSingleLineText(errorMessage(err), 140),
        checkedAt,
      });
    });
  });
}

export async function collectProbes(): Promise<ProbeItem[]> {
  return Promise.all(
    PROBE_TARGETS.map((target) =>
      target.kind === "http" ? probeHttp(target) : probeTcp(target),
    ),
  );
}

export async function collectHostMetrics(): Promise<HostMetrics> {
  let memTotalBytes = os.totalmem();
  let memAvailableBytes = os.freemem();

  try {
    const meminfo = await fsp.readFile("/proc/meminfo", "utf8");
    const totalMatch = meminfo.match(/^MemTotal:\s+(\d+)\s+kB/m);
    const availMatch = meminfo.match(/^MemAvailable:\s+(\d+)\s+kB/m);
    if (totalMatch) memTotalBytes = Number(totalMatch[1]) * 1024;
    if (availMatch) memAvailableBytes = Number(availMatch[1]) * 1024;
  } catch {
    // Non-Linux fallback already set from os.*
  }

  const memUsedPercent =
    memTotalBytes > 0
      ? Number((((memTotalBytes - memAvailableBytes) / memTotalBytes) * 100).toFixed(1))
      : 0;

  let diskTotalBytes = 0;
  let diskUsedBytes = 0;
  let diskFreeBytes = 0;
  let diskUsedPercent = 0;
  try {
    const stat = await fsp.statfs(process.platform === "win32" ? process.cwd() : "/");
    const bsize = Number(stat.bsize);
    diskTotalBytes = Number(stat.blocks) * bsize;
    diskFreeBytes = Number(stat.bavail) * bsize;
    diskUsedBytes = Math.max(0, diskTotalBytes - diskFreeBytes);
    diskUsedPercent =
      diskTotalBytes > 0
        ? Number(((diskUsedBytes / diskTotalBytes) * 100).toFixed(1))
        : 0;
  } catch {
    // ignore
  }

  const [load1m, load5m, load15m] = os.loadavg();
  return {
    hostname: os.hostname(),
    uptimeSeconds: Math.floor(os.uptime()),
    load1m: Number(load1m.toFixed(2)),
    load5m: Number(load5m.toFixed(2)),
    load15m: Number(load15m.toFixed(2)),
    cpuCores: Math.max(1, os.cpus().length),
    memTotalBytes,
    memAvailableBytes,
    memUsedPercent,
    diskTotalBytes,
    diskUsedBytes,
    diskFreeBytes,
    diskUsedPercent,
  };
}

function dockerRequest(
  reqPath: string,
  method: "GET" | "POST" = "GET",
  timeoutMs = 5000,
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        socketPath: "/var/run/docker.sock",
        path: reqPath,
        method,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    req.on("timeout", () => req.destroy(new Error("Docker socket timeout")));
    req.on("error", reject);
    req.end();
  });
}

export async function collectContainers(): Promise<ContainerItem[]> {
  try {
    const res = await dockerRequest("/containers/json?all=1");
    if (res.status !== 200) return [];
    const list = JSON.parse(res.body.toString("utf8")) as Array<{
      Id?: string;
      Names?: string[];
      Image?: string;
      State?: string;
      Status?: string;
      Created?: number;
      Labels?: Record<string, string>;
    }>;

    return list
      .map((item) => {
        const name = (item.Names?.[0] ?? "").replace(/^\//, "");
        const statusText = item.Status ?? "";
        const state = item.State ?? "unknown";
        let health = state === "running" ? "none" : state;
        if (/\(healthy\)/i.test(statusText)) health = "healthy";
        else if (/\(unhealthy\)/i.test(statusText)) health = "unhealthy";
        else if (/\(health:\s*starting\)/i.test(statusText)) health = "starting";

        return {
          id: (item.Id ?? "").slice(0, 12),
          name,
          image: item.Image ?? "",
          state,
          statusText,
          health,
          project: item.Labels?.["com.docker.compose.project"] ?? "",
          service: item.Labels?.["com.docker.compose.service"] ?? "",
          createdAt: Number(item.Created ?? 0),
          restartAllowed: validateContainerName(name) !== null,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

export async function restartDockerContainer(name: string): Promise<void> {
  const valid = validateContainerName(name);
  if (!valid) {
    throw new Error("Container is not in the restart allowlist.");
  }
  const res = await dockerRequest(
    `/containers/${encodeURIComponent(valid)}/restart?t=10`,
    "POST",
    25_000,
  );
  if (res.status < 200 || res.status >= 300) {
    throw new Error(
      `Docker restart failed (HTTP ${res.status}): ${sanitizeSingleLineText(res.body.toString("utf8"), 160)}`,
    );
  }
}

export function demuxDockerLogs(buf: Buffer): string[] {
  if (buf.length === 0) return [];
  const looksMultiplexed =
    buf.length >= 8 &&
    (buf[0] === 0 || buf[0] === 1 || buf[0] === 2) &&
    buf[1] === 0 &&
    buf[2] === 0 &&
    buf[3] === 0;

  if (!looksMultiplexed) {
    return buf
      .toString("utf8")
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);
  }

  const parts: string[] = [];
  let offset = 0;
  while (offset + 8 <= buf.length) {
    const stream = buf[offset];
    if (
      (stream !== 0 && stream !== 1 && stream !== 2) ||
      buf[offset + 1] !== 0 ||
      buf[offset + 2] !== 0 ||
      buf[offset + 3] !== 0
    ) {
      return buf
        .toString("utf8")
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
    }
    const len = buf.readUInt32BE(offset + 4);
    offset += 8;
    if (len === 0) continue;
    const end = Math.min(offset + len, buf.length);
    parts.push(buf.subarray(offset, end).toString("utf8"));
    offset = end;
  }

  return parts
    .join("")
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
}

export async function fetchDockerLogs(
  containerName: string,
  tail = 120,
): Promise<Array<{ ts: string; stream: string; line: string }>> {
  const valid = validateContainerName(containerName);
  if (!valid) {
    throw new Error("Container is not in the log inspection allowlist.");
  }
  const safeTail = Math.min(Math.max(Math.floor(tail), 10), 400);
  const res = await dockerRequest(
    `/containers/${encodeURIComponent(valid)}/logs?stdout=1&stderr=1&timestamps=1&tail=${safeTail}`,
    "GET",
    6000,
  );
  if (res.status !== 200) {
    throw new Error(`Docker logs failed (HTTP ${res.status})`);
  }
  return demuxDockerLogs(res.body).map((raw) => {
    const spaceIdx = raw.indexOf(" ");
    if (spaceIdx > 15 && /^\d{4}-\d{2}-\d{2}T/.test(raw.slice(0, spaceIdx))) {
      return {
        ts: raw.slice(0, spaceIdx),
        stream: valid,
        line: redactSecrets(raw.slice(spaceIdx + 1)),
      };
    }
    return { ts: "", stream: valid, line: redactSecrets(raw) };
  });
}

export async function queryLokiLogs(params: {
  container?: string;
  search?: string;
  minutes?: number;
  limit?: number;
}): Promise<Array<{ ts: string; stream: string; line: string }>> {
  const rawLimit = Number(params.limit ?? 120);
  const rawMinutes = Number(params.minutes ?? 60);
  const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.floor(rawLimit), 10), 250) : 120;
  const minutes = Number.isFinite(rawMinutes)
    ? Math.min(Math.max(Math.floor(rawMinutes), 5), 1440)
    : 60;

  const endNs = BigInt(Date.now()) * 1_000_000n;
  const startNs = endNs - BigInt(minutes) * 60_000_000_000n;

  let selector = `{job=~"docker|nginx"}`;
  if (params.container && params.container !== "all") {
    const valid = validateContainerName(params.container);
    if (!valid) {
      throw new Error("Invalid container filter");
    }
    selector = `{container="${valid}"}`;
  }

  let query = selector;
  if (params.search && params.search.trim().length > 0) {
    const sanitized = params.search
      .replace(/["\\\r\n\0]/g, " ")
      .trim()
      .slice(0, 80);
    if (sanitized) {
      query = `${selector} |= "${sanitized}"`;
    }
  }

  const qs = new URLSearchParams({
    query,
    start: startNs.toString(),
    end: endNs.toString(),
    limit: String(limit),
    direction: "backward",
  });

  const url = `http://127.0.0.1:3100/loki/api/v1/query_range?${qs.toString()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
  if (!res.ok) {
    throw new Error(`Loki HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    data?: {
      result?: Array<{
        stream?: Record<string, string>;
        values?: Array<[string, string]>;
      }>;
    };
  };

  const rows: Array<{ tsNum: number; ts: string; stream: string; line: string }> = [];
  for (const s of payload.data?.result ?? []) {
    const streamLabel =
      s.stream?.container || s.stream?.container_name || s.stream?.job || s.stream?.filename || "loki";
    for (const [tsStr, line] of s.values ?? []) {
      const ms = Math.floor(Number(tsStr) / 1_000_000);
      rows.push({
        tsNum: ms,
        ts: Number.isFinite(ms) ? new Date(ms).toISOString() : "",
        stream: streamLabel,
        line: redactSecrets(line),
      });
    }
  }

  return rows
    .sort((a, b) => b.tsNum - a.tsNum)
    .slice(0, limit)
    .map(({ ts, stream, line }) => ({ ts, stream, line }));
}

async function queryLokiRawRange(query: string, startMs: number, endMs: number, limit: number) {
  const startNs = BigInt(Math.max(0, Math.floor(startMs))) * 1_000_000n;
  const endNs = BigInt(Math.max(0, Math.floor(endMs))) * 1_000_000n;
  const qs = new URLSearchParams({
    query,
    start: startNs.toString(),
    end: endNs.toString(),
    limit: String(limit),
    direction: "forward",
  });
  const url = `http://127.0.0.1:3100/loki/api/v1/query_range?${qs.toString()}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(4500) });
  if (!res.ok) {
    throw new Error(`Loki HTTP ${res.status}`);
  }
  const payload = (await res.json()) as {
    data?: {
      result?: Array<{
        stream?: Record<string, string>;
        values?: Array<[string, string]>;
      }>;
    };
  };
  const rows: Array<{ ts: string; stream: string; line: string }> = [];
  for (const s of payload.data?.result ?? []) {
    const streamLabel =
      s.stream?.container || s.stream?.container_name || s.stream?.job || s.stream?.filename || "loki";
    for (const [tsStr, line] of s.values ?? []) {
      const ms = Math.floor(Number(tsStr) / 1_000_000);
      rows.push({
        ts: Number.isFinite(ms) ? new Date(ms).toISOString() : new Date().toISOString(),
        stream: streamLabel,
        line,
      });
    }
  }
  return rows;
}

export function buildInfraErrorCandidates(
  probes: ProbeItem[],
  backups: BackupState,
  nowMs = Date.now(),
): ErrorCandidate[] {
  const candidates: ErrorCandidate[] = [];
  const bucket5m = Math.floor(nowMs / 300_000);

  for (const probe of probes) {
    if (probe.status !== "down") continue;
    const ts = probe.checkedAt || new Date(nowMs).toISOString();
    const detail = sanitizeSingleLineText(probe.detail || "Health probe failed", 200);
    const title = `Probe Down — ${probe.label}`;
    candidates.push({
      timestamp: ts,
      source: probe.id,
      service: probe.id,
      category: "infra-probe",
      severity: probe.category === "datastore" || probe.category === "public" ? "critical" : "error",
      errorName: probe.httpStatus ? `HTTP_${probe.httpStatus}` : "ProbeDown",
      message: `${probe.label} (${probe.target}): ${detail}`,
      title,
      method: probe.target.startsWith("http") ? "GET" : null,
      path: probe.target.startsWith("http") ? probe.target : null,
      statusCode: probe.httpStatus,
      requestId: null,
      stackPreview: null,
      rawLine: `[probe:${probe.id}] status=${probe.status} detail=${detail}`,
      eventKey: computeEventKey(String(bucket5m), `probe:${probe.id}`, detail),
    });
  }

  if (backups.metrics.lastStatus === 0 && backups.metrics.lastAttemptTs) {
    const ts = new Date(backups.metrics.lastAttemptTs * 1000).toISOString();
    candidates.push({
      timestamp: ts,
      source: "indihub-backup.service",
      service: "indihub-backup",
      category: "backup",
      severity: "critical",
      errorName: "BackupFailed",
      message: "Daily PostgreSQL + R2 encrypted backup reported failed exit status (0).",
      title: "Backup Failed — indihub-backup.service",
      method: null,
      path: null,
      statusCode: null,
      requestId: null,
      stackPreview: backups.backupLogTail.slice(-6).map((l) => redactSecrets(l)).join("\n") || null,
      rawLine: `indihub-backup.service failed at attemptTs=${backups.metrics.lastAttemptTs}`,
      eventKey: computeEventKey(String(backups.metrics.lastAttemptTs), "backup", "lastStatus=0"),
    });
  }

  if (backups.metrics.restoreTestLastStatus === 0) {
    const ts = new Date(nowMs).toISOString();
    candidates.push({
      timestamp: ts,
      source: "indihub-restore-test.service",
      service: "indihub-restore-test",
      category: "backup",
      severity: "error",
      errorName: "RestoreDrillFailed",
      message: "Automated pg_restore verification drill reported failed status (0).",
      title: "Restore Drill Failed — indihub-restore-test.service",
      method: null,
      path: null,
      statusCode: null,
      requestId: null,
      stackPreview: backups.restoreLogTail.slice(-6).map((l) => redactSecrets(l)).join("\n") || null,
      rawLine: `indihub-restore-test.service failed (bucket=${bucket5m})`,
      eventKey: computeEventKey(String(Math.floor(nowMs / 3_600_000)), "restore-test", "lastStatus=0"),
    });
  }

  return candidates;
}

export async function collectErrorLogEntries(params: {
  sinceMs: number | null;
  containers: ContainerItem[];
  probes: ProbeItem[];
  backups: BackupState;
}): Promise<{
  candidates: ErrorCandidate[];
  sourceMode: ErrorSummaryState["sourceMode"];
  ingestError: string | null;
}> {
  const nowMs = Date.now();
  const sixHoursAgo = nowMs - 6 * 60 * 60 * 1000;
  const startMs =
    params.sinceMs && Number.isFinite(params.sinceMs)
      ? Math.max(params.sinceMs - 10_000, sixHoursAgo)
      : nowMs - 60 * 60 * 1000;

  const infraCandidates = buildInfraErrorCandidates(params.probes, params.backups, nowMs);
  const candidates: ErrorCandidate[] = [...infraCandidates];

  try {
    const [appRows, nginxRows] = await Promise.all([
      queryLokiRawRange(
        `{container=~"indihub-api-.*|indihub-worker"} |~ "\\"level\\":(50|60)|(?i)(unhandled|exception|fatal|typeerror|referenceerror|econnrefused|error \\\\[)"`,
        startMs,
        nowMs,
        250,
      ),
      queryLokiRawRange(
        `{job="nginx", log_type=~"access|error"} |~ "\\" [5][0-9]{2} |\\\\[(error|crit|alert|emerg)\\\\]"`,
        startMs,
        nowMs,
        150,
      ).catch(() => [] as Array<{ ts: string; stream: string; line: string }>),
    ]);

    for (const row of [...appRows, ...nginxRows]) {
      const parsed = parseRawLogToErrorCandidate(row);
      if (parsed) candidates.push(parsed);
    }

    return {
      candidates,
      sourceMode: "loki",
      ingestError: null,
    };
  } catch (err) {
    // Fallback to Docker socket tailing of running API/Worker containers when Loki is unavailable
    const targets = params.containers
      .filter(
        (c) =>
          c.state === "running" &&
          c.restartAllowed &&
          /^indihub-(api-(blue|green)|worker)$/.test(c.name),
      )
      .map((c) => c.name);

    const fallbackTargets =
      targets.length > 0 ? targets : ["indihub-api-blue", "indihub-api-green", "indihub-worker"];

    let anyDockerRead = false;
    for (const name of fallbackTargets) {
      try {
        const rows = await fetchDockerLogs(name, 120);
        anyDockerRead = true;
        for (const row of rows) {
          const parsed = parseRawLogToErrorCandidate({
            ts: row.ts || new Date(nowMs).toISOString(),
            stream: row.stream || name,
            line: row.line,
          });
          if (parsed) candidates.push(parsed);
        }
      } catch {
        // Container might not exist on inactive slot
      }
    }

    return {
      candidates,
      sourceMode: anyDockerRead ? "docker" : "idle",
      ingestError: sanitizeSingleLineText(
        `Loki unavailable (${errorMessage(err)}); ${anyDockerRead ? "using Docker socket fallback" : "no Docker fallback logs read"}`,
        160,
      ),
    };
  }
}

export async function collectSystemdUnits(): Promise<SystemdUnitItem[]> {
  try {
    const { stdout } = await execFileAsync(
      "systemctl",
      [
        "show",
        ...SYSTEMD_UNITS,
        "--property=Id,ActiveState,SubState,NextElapseUSecRealtime,LastTriggerUSec",
        "--no-pager",
      ],
      { timeout: 5000 },
    );

    const blocks = stdout
      .trim()
      .split(/\n\s*\n/)
      .filter((b) => b.trim().length > 0);

    return blocks.map((block) => {
      const map: Record<string, string> = {};
      for (const line of block.split(/\r?\n/)) {
        const idx = line.indexOf("=");
        if (idx > 0) {
          map[line.slice(0, idx)] = line.slice(idx + 1).trim();
        }
      }
      const nextRaw = map["NextElapseUSecRealtime"] || "";
      const lastRaw = map["LastTriggerUSec"] || "";
      return {
        name: map["Id"] || "unknown",
        activeState: map["ActiveState"] || "unknown",
        subState: map["SubState"] || "unknown",
        nextElapse: nextRaw && nextRaw !== "n/a" ? nextRaw : null,
        lastTrigger: lastRaw && lastRaw !== "n/a" ? lastRaw : null,
      };
    });
  } catch {
    return [];
  }
}

export async function collectAlerts(): Promise<{
  sourceStatus: "ok" | "unavailable";
  error: string | null;
  items: AlertRuleItem[];
}> {
  try {
    const res = await fetch("http://127.0.0.1:9091/api/v1/rules", {
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) {
      throw new Error(`Prometheus returned HTTP ${res.status}`);
    }
    const body = (await res.json()) as {
      data?: {
        groups?: Array<{
          rules?: Array<{
            type?: string;
            name?: string;
            state?: string;
            health?: string;
            labels?: Record<string, string>;
            annotations?: Record<string, string>;
          }>;
        }>;
      };
    };

    const items: AlertRuleItem[] = [];
    for (const group of body.data?.groups ?? []) {
      for (const rule of group.rules ?? []) {
        if (rule.type !== "alerting") continue;
        items.push({
          name: rule.name ?? "unnamed_rule",
          state: rule.state ?? "unknown",
          health: rule.health ?? "unknown",
          severity: rule.labels?.severity ?? "info",
          summary: sanitizeSingleLineText(
            rule.annotations?.summary ?? rule.annotations?.description ?? "",
            200,
          ),
          source: "prometheus",
        });
      }
    }

    const order: Record<string, number> = { firing: 0, pending: 1, inactive: 2 };
    items.sort((a, b) => (order[a.state] ?? 3) - (order[b.state] ?? 3) || a.name.localeCompare(b.name));
    return { sourceStatus: "ok", error: null, items };
  } catch (err) {
    return {
      sourceStatus: "unavailable",
      error: sanitizeSingleLineText(errorMessage(err), 140),
      items: [],
    };
  }
}

export async function collectBackupPromMetrics(textfileDir: string): Promise<BackupMetricsState> {
  let backupMap: Record<string, number> = {};
  let restoreMap: Record<string, number> = {};

  try {
    const raw = await fsp.readFile(path.join(textfileDir, "indihub_backup.prom"), "utf8");
    backupMap = parsePromTextfile(raw);
  } catch {
    // ignore missing
  }
  try {
    const raw = await fsp.readFile(path.join(textfileDir, "indihub_restore_test.prom"), "utf8");
    restoreMap = parsePromTextfile(raw);
  } catch {
    // ignore missing
  }

  const numOrNull = (v: number | undefined): number | null =>
    v !== undefined && Number.isFinite(v) ? v : null;

  return {
    lastStatus: numOrNull(backupMap["indihub_backup_last_status"]),
    lastAttemptTs: numOrNull(backupMap["indihub_backup_last_attempt_timestamp"]),
    lastSuccessTs: numOrNull(backupMap["indihub_backup_last_success_timestamp"]),
    durationSec: numOrNull(backupMap["indihub_backup_duration_seconds"]),
    localBytes: numOrNull(backupMap["indihub_backup_local_bytes"]),
    r2Configured: backupMap["indihub_backup_r2_configured"] === 1,
    r2SnapshotCount: Number(backupMap["indihub_backup_r2_snapshot_count"] ?? 0),
    restoreTestLastStatus: numOrNull(restoreMap["indihub_restore_test_last_status"]),
    restoreTestLastSuccessTs: numOrNull(restoreMap["indihub_restore_test_last_success_timestamp"]),
    restoreTestDurationSec: numOrNull(restoreMap["indihub_restore_test_duration_seconds"]),
    restoreTestTablesProd: numOrNull(restoreMap['indihub_restore_test_table_count{db="indihub"}']),
    restoreTestTablesStaging: numOrNull(restoreMap['indihub_restore_test_table_count{db="indihub_staging"}']),
    restoreTestUsersProd: numOrNull(restoreMap['indihub_restore_test_user_count{db="indihub"}']),
    restoreTestUsersStaging: numOrNull(restoreMap['indihub_restore_test_user_count{db="indihub_staging"}']),
  };
}

export async function collectBackupState(
  cfg: RuntimeConfig,
  previous: BackupState,
  includeSlowR2: boolean,
): Promise<BackupState> {
  const metrics = await collectBackupPromMetrics(cfg.textfileDir);
  const next: BackupState = {
    ...previous,
    metrics: {
      ...metrics,
      r2SnapshotCount:
        previous.r2Snapshots.length > 0 ? previous.r2Snapshots.length : metrics.r2SnapshotCount,
      r2Configured: previous.r2Snapshots.length > 0 ? true : metrics.r2Configured,
    },
  };

  if (!includeSlowR2) {
    return next;
  }

  try {
    const r2Raw = await execOpsHelper(cfg.execBin, ["r2-snapshots"], 45_000);
    const parsed = JSON.parse(r2Raw) as {
      configured: boolean;
      snapshots: R2SnapshotItem[];
      stats?: { total_size?: number; total_file_count?: number } | null;
      error: string | null;
    };
    next.r2Snapshots = Array.isArray(parsed.snapshots) ? parsed.snapshots : [];
    next.r2LastSyncedAt = new Date().toISOString();
    next.r2SyncError = parsed.error ? sanitizeSingleLineText(parsed.error, 180) : null;
    next.r2RestoreSizeBytes =
      typeof parsed.stats?.total_size === "number" ? parsed.stats.total_size : null;
    next.r2FileCount =
      typeof parsed.stats?.total_file_count === "number" ? parsed.stats.total_file_count : null;
    next.metrics.r2Configured = Boolean(parsed.configured);
    next.metrics.r2SnapshotCount = next.r2Snapshots.length;
  } catch (err) {
    next.r2SyncError = sanitizeSingleLineText(errorMessage(err), 180);
  }

  try {
    const localRaw = await execOpsHelper(cfg.execBin, ["local-backups"], 10_000);
    const parsed = JSON.parse(localRaw) as {
      backups?: Array<{
        name: string;
        totalBytes: number;
        checksumValid?: boolean | null;
        files: Array<{ path: string }>;
      }>;
    };
    const items: LocalBackupItem[] = (parsed.backups ?? []).map((b) => ({
      stamp: b.name,
      sizeBytes: b.totalBytes,
      files: b.files.map((f) => f.path),
      checksumValid: b.checksumValid ?? null,
    }));
    next.localBackups = items;
  } catch {
    // keep previous
  }

  try {
    const bLogs = await execOpsHelper(cfg.execBin, ["backup-logs"], 6000);
    next.backupLogTail = bLogs
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-80)
      .map((l) => redactSecrets(l));
  } catch {
    // keep previous
  }

  try {
    const rLogs = await execOpsHelper(cfg.execBin, ["restore-logs"], 6000);
    next.restoreLogTail = rLogs
      .split(/\r?\n/)
      .filter(Boolean)
      .slice(-80)
      .map((l) => redactSecrets(l));
  } catch {
    // keep previous
  }

  try {
    await fsp.mkdir(cfg.stateDir, { recursive: true, mode: 0o750 });
    await fsp.writeFile(
      path.join(cfg.stateDir, "r2-cache.json"),
      JSON.stringify({
        r2Snapshots: next.r2Snapshots,
        r2LastSyncedAt: next.r2LastSyncedAt,
        r2RestoreSizeBytes: next.r2RestoreSizeBytes ?? null,
        r2FileCount: next.r2FileCount ?? null,
        localBackups: next.localBackups,
      }),
      { encoding: "utf8", mode: 0o600 },
    );
  } catch {
    // ignore cache write issues
  }

  return next;
}

export async function listR2SnapshotFiles(
  cfg: RuntimeConfig,
  snapshotId: string,
): Promise<{
  snapshotId: string;
  entries: Array<{ path: string; type: string; size: number; mtime: string }>;
  truncated: boolean;
}> {
  const valid = validateSnapshotId(snapshotId);
  if (!valid) {
    throw new Error("Invalid snapshot id.");
  }
  const stdout = await execOpsHelper(cfg.execBin, ["r2-ls", valid], 45_000);
  return JSON.parse(stdout) as {
    snapshotId: string;
    entries: Array<{ path: string; type: string; size: number; mtime: string }>;
    truncated: boolean;
  };
}

export async function triggerSystemdJob(
  cfg: RuntimeConfig,
  kind: "backup" | "restore-test",
): Promise<{ started: boolean; alreadyRunning: boolean; unit: string }> {
  const cmd = kind === "backup" ? "backup-run" : "restore-test";
  const stdout = await execOpsHelper(cfg.execBin, [cmd], 10_000);
  return JSON.parse(stdout) as { started: boolean; alreadyRunning: boolean; unit: string };
}

export async function collectSecurityState(cfg: RuntimeConfig): Promise<SecurityState> {
  try {
    const stdout = await execOpsHelper(cfg.execBin, ["security-summary"], 25_000);
    const raw = JSON.parse(stdout) as {
      csfDenyRaw: string;
      lfdLines: string[];
      authLines: string[];
      ssOutput: string;
      sslCerts: Array<{ domain: string; expiresAt: string; daysRemaining: number | null }>;
      updates: {
        pendingSecurity: number;
        pendingTotal: number;
        sample: Array<{ package: string; security: boolean }>;
      };
    };

    const pkgList = (raw.updates?.sample ?? []).map((u) =>
      u.security ? `${u.package} (security)` : u.package,
    );

    return {
      collectedAt: new Date().toISOString(),
      error: null,
      csfDenyList: parseCsfDeny(raw.csfDenyRaw ?? ""),
      lfdRecentBlocks: parseLfdLog(raw.lfdLines ?? []),
      sshFailures: parseAuthLog(raw.authLines ?? []),
      listeningPorts: parseSsPorts(raw.ssOutput ?? ""),
      tlsCerts: (raw.sslCerts ?? []).map((c) => ({
        name: c.domain,
        expiresAt: c.expiresAt,
        daysRemaining: c.daysRemaining ?? 0,
      })),
      aptSecurityUpdatesCount: Number(raw.updates?.pendingSecurity ?? 0),
      aptSecurityPackages: pkgList,
    };
  } catch (err) {
    return {
      collectedAt: new Date().toISOString(),
      error: sanitizeSingleLineText(errorMessage(err), 180),
      csfDenyList: [],
      lfdRecentBlocks: [],
      sshFailures: { recentFailures24h: 0, topOffenders: [], recentLines: [] },
      listeningPorts: [],
      tlsCerts: [],
      aptSecurityUpdatesCount: 0,
      aptSecurityPackages: [],
    };
  }
}

export async function blockCsfIp(
  cfg: RuntimeConfig,
  rawIp: string,
  comment: string,
): Promise<{ ip: string; output: string }> {
  const valid = validateBlockIp(rawIp);
  if (!valid.ok) {
    throw new Error(valid.reason);
  }
  const cleanComment =
    sanitizeSingleLineText(comment, 80)
      .replace(/[^a-zA-Z0-9 _.:-]/g, "")
      .trim() || "Blocked via Ops Portal";
  const stdout = await execOpsHelper(cfg.execBin, ["csf-deny", valid.ip, cleanComment], 20_000);
  const parsed = JSON.parse(stdout) as { ip: string; output: string };
  return { ip: parsed.ip, output: sanitizeSingleLineText(parsed.output ?? "", 180) };
}

export async function unblockCsfIp(
  cfg: RuntimeConfig,
  rawIp: string,
): Promise<{ ip: string; output: string }> {
  const valid = validateUnblockIp(rawIp);
  if (!valid.ok) {
    throw new Error(valid.reason);
  }
  const stdout = await execOpsHelper(cfg.execBin, ["csf-unblock", valid.ip], 20_000);
  const parsed = JSON.parse(stdout) as { ip: string; output: string };
  return { ip: parsed.ip, output: sanitizeSingleLineText(parsed.output ?? "", 180) };
}

let cachedSpecMtime = 0;
let cachedEndpoints: OpenApiEndpointItem[] = [];

export async function loadOpenApiCatalog(repoDir: string): Promise<{
  specPath: string;
  count: number;
  endpoints: OpenApiEndpointItem[];
  error: string | null;
}> {
  const specPath = path.join(repoDir, "docs", "architecture", "contracts", "openapi.json");
  try {
    const st = await fsp.stat(specPath);
    if (st.mtimeMs !== cachedSpecMtime || cachedEndpoints.length === 0) {
      const raw = await fsp.readFile(specPath, "utf8");
      cachedEndpoints = parseOpenApiSpec(raw);
      cachedSpecMtime = st.mtimeMs;
    }
    return {
      specPath,
      count: cachedEndpoints.length,
      endpoints: cachedEndpoints,
      error: null,
    };
  } catch (err) {
    return {
      specPath,
      count: 0,
      endpoints: [],
      error: sanitizeSingleLineText(errorMessage(err), 140),
    };
  }
}

export async function appendAuditEntry(
  stateDir: string,
  entry: AuditEntry,
): Promise<{ entries: AuditEntry[]; integrity: AuditIntegrityState }> {
  return appendTamperEvidentAudit(stateDir, entry);
}

export async function loadAuditEntries(
  stateDir: string,
): Promise<{ entries: AuditEntry[]; integrity: AuditIntegrityState }> {
  return loadAuditState(stateDir);
}

export function deriveOverallStatus(
  probes: ProbeItem[],
  alerts: AlertRuleItem[],
  backups: BackupState,
): HealthStatus {
  const criticalIds = new Set(["web-public", "api-public", "postgres", "redis"]);
  if (probes.some((p) => criticalIds.has(p.id) && p.status === "down")) {
    return "down";
  }
  if (probes.some((p) => p.status === "down" || p.status === "degraded")) {
    return "degraded";
  }
  if (alerts.some((a) => a.state === "firing" && a.severity === "critical")) {
    return "down";
  }
  if (alerts.some((a) => a.state === "firing")) {
    return "degraded";
  }
  if (backups.metrics.lastStatus === 0 || backups.metrics.restoreTestLastStatus === 0) {
    return "degraded";
  }
  return "up";
}

export function deriveActiveSlot(containers: ContainerItem[]): "blue" | "green" | "unknown" {
  const apiBlue = containers.find((c) => c.name === "indihub-api-blue");
  const apiGreen = containers.find((c) => c.name === "indihub-api-green");
  if (apiBlue?.state === "running" && apiGreen?.state !== "running") return "blue";
  if (apiGreen?.state === "running" && apiBlue?.state !== "running") return "green";
  return "unknown";
}
