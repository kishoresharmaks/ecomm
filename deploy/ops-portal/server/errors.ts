import crypto from "node:crypto";
import fsp from "node:fs/promises";
import path from "node:path";
import type {
  ErrorIssueCategory,
  ErrorIssueSeverity,
  ErrorIssueStatus,
  ErrorSampleEvent,
  ErrorSummaryState,
  TrackedErrorIssue,
} from "../shared/types.js";
import { redactSecrets, sanitizeSingleLineText } from "./allowlist.js";

const ERRORS_FILE_NAME = "errors.json";
const MAX_STORED_ISSUES = 300;
const MAX_SAMPLES_PER_ISSUE = 8;
const MAX_RECENT_EVENT_KEYS = 3000;
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

export interface ErrorCandidate {
  timestamp: string;
  source: string;
  service: string;
  category: ErrorIssueCategory;
  severity: ErrorIssueSeverity;
  errorName: string | null;
  message: string;
  title: string;
  method: string | null;
  path: string | null;
  statusCode: number | null;
  requestId: string | null;
  stackPreview: string | null;
  rawLine: string;
  eventKey: string;
}

interface PersistedErrorsFile {
  version: 1;
  lastIngestedAt: string | null;
  lastIngestedMs: number | null;
  sourceMode: ErrorSummaryState["sourceMode"];
  ingestError: string | null;
  issues: TrackedErrorIssue[];
}

export interface ErrorStoreSnapshot {
  issues: TrackedErrorIssue[];
  summary: ErrorSummaryState;
  lastIngestedMs: number | null;
}

const errorWriteQueues = new Map<string, Promise<unknown>>();
const seenKeysByStateDir = new Map<string, Set<string>>();

function enqueueErrorWrite<T>(stateDir: string, fn: () => Promise<T>): Promise<T> {
  const prev = errorWriteQueues.get(stateDir) ?? Promise.resolve();
  const next = prev.then(fn, fn);
  errorWriteQueues.set(
    stateDir,
    next.catch(() => undefined),
  );
  return next;
}

function getSeenKeySet(stateDir: string, issues: TrackedErrorIssue[]): Set<string> {
  let set = seenKeysByStateDir.get(stateDir);
  if (!set) {
    set = new Set<string>();
    for (const issue of issues) {
      for (const sample of issue.samples) {
        if (sample.eventKey) set.add(sample.eventKey);
      }
    }
    seenKeysByStateDir.set(stateDir, set);
  }
  return set;
}

function rememberSeenKey(set: Set<string>, key: string): void {
  if (set.has(key)) return;
  set.add(key);
  if (set.size > MAX_RECENT_EVENT_KEYS) {
    const excess = set.size - MAX_RECENT_EVENT_KEYS;
    let removed = 0;
    for (const old of set) {
      set.delete(old);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

export function normalizeServiceName(source: string): string {
  const clean = source.trim().toLowerCase();
  if (/^indihub-api-(blue|green)$/.test(clean)) return "indihub-api";
  if (/^indihub-web-(blue|green)$/.test(clean)) return "indihub-web";
  if (clean.includes("nginx")) return "nginx";
  return clean || "unknown";
}

export function normalizeUrlPath(rawPath: string | null | undefined): string | null {
  if (!rawPath) return null;
  const scrubbed = redactSecrets(rawPath).trim();
  const noQuery = scrubbed.split("?")[0] || scrubbed;
  return noQuery.slice(0, 220);
}

export function normalizeSignatureText(input: string): string {
  return input
    .replace(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, "<ts>")
    .replace(/\b\d{10,13}\b/g, "<epoch>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "<ip>")
    .replace(/\/[0-9a-f]{20,}(?=\/|$)/gi, "/<id>")
    .replace(/\/\d+(?=\/|$)/g, "/:id")
    .replace(/\b(?:req|ord|pay|usr|tx|sub|cus)_[a-zA-Z0-9_-]{6,}\b/g, "<entity_id>")
    .replace(/\b\d+\b/g, "<num>")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function redactMultilineStack(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const lines = raw
    .split(/\r?\n/)
    .slice(0, 12)
    .map((line) => redactSecrets(line).replace(/\0/g, "").trimEnd())
    .filter((line) => line.length > 0);
  if (lines.length === 0) return null;
  return lines.join("\n").slice(0, 1400);
}

export function computeEventKey(ts: string, source: string, line: string): string {
  return crypto
    .createHash("sha256")
    .update(`${ts}|${source}|${line}`, "utf8")
    .digest("hex")
    .slice(0, 20);
}

function computeIssueFingerprint(parts: {
  category: ErrorIssueCategory;
  service: string;
  statusCode: number | null;
  method: string | null;
  path: string | null;
  errorName: string | null;
  message: string;
}): string {
  const normPath = parts.path ? normalizeSignatureText(parts.path) : "";
  const normMsg = normalizeSignatureText(parts.message).slice(0, 220);
  const canonical = [
    parts.category,
    parts.service,
    parts.statusCode ?? "",
    parts.method ?? "",
    normPath,
    (parts.errorName ?? "").toLowerCase(),
    normMsg,
  ].join("|");
  return crypto.createHash("sha256").update(canonical, "utf8").digest("hex");
}

function classifyContainerCategory(source: string): ErrorIssueCategory {
  const low = source.toLowerCase();
  if (low.includes("worker")) return "worker";
  if (low.includes("api")) return "api";
  if (low.includes("nginx")) return "nginx-error";
  return "other";
}

function safeTimestamp(rawTs: string | number | undefined): string {
  if (typeof rawTs === "number" && Number.isFinite(rawTs)) {
    const ms = rawTs > 1_000_000_000_000 ? rawTs : rawTs * 1000;
    return new Date(ms).toISOString();
  }
  if (typeof rawTs === "string" && rawTs.trim()) {
    const parsed = Date.parse(rawTs);
    if (Number.isFinite(parsed)) {
      return new Date(parsed).toISOString();
    }
  }
  return new Date().toISOString();
}

export function parseRawLogToErrorCandidate(row: {
  ts: string;
  stream: string;
  line: string;
}): ErrorCandidate | null {
  const source = row.stream.trim() || "unknown";
  const rawLine = row.line.trim();
  if (!rawLine) return null;

  const redactedLine = sanitizeSingleLineText(rawLine, 500);
  const service = normalizeServiceName(source);

  // 1. Try structured JSON log (NestJS PinoLogger format)
  if (rawLine.startsWith("{") && rawLine.endsWith("}")) {
    try {
      const obj = JSON.parse(rawLine) as Record<string, unknown>;
      const level = typeof obj.level === "number" ? obj.level : null;
      const errObj =
        obj.err && typeof obj.err === "object" && !Array.isArray(obj.err)
          ? (obj.err as Record<string, unknown>)
          : null;
      const msg = typeof obj.msg === "string" ? obj.msg : typeof obj.message === "string" ? obj.message : "";
      const errName =
        typeof errObj?.name === "string"
          ? errObj.name
          : typeof errObj?.type === "string"
            ? errObj.type
            : typeof obj.errorName === "string"
              ? obj.errorName
              : null;
      const errMessage =
        typeof errObj?.message === "string"
          ? errObj.message
          : typeof obj.errorMessage === "string"
            ? obj.errorMessage
            : "";

      const statusCode =
        typeof obj.statusCode === "number" && Number.isFinite(obj.statusCode)
          ? obj.statusCode
          : typeof obj.status === "number" && Number.isFinite(obj.status)
            ? obj.status
            : null;

      // Skip info/debug and expected 4xx warnings (e.g. BadRequestException logged as level 40)
      const isServerOrFatalJson =
        (level !== null && level >= 50) ||
        (statusCode !== null && statusCode >= 500) ||
        (level === null && Boolean(errObj));

      if (!isServerOrFatalJson) {
        return null;
      }

      const method = typeof obj.method === "string" ? obj.method.toUpperCase().slice(0, 12) : null;
      const cleanPath = normalizeUrlPath(
        typeof obj.path === "string" ? obj.path : typeof obj.url === "string" ? obj.url : null,
      );
      const requestId =
        typeof obj.requestId === "string"
          ? sanitizeSingleLineText(obj.requestId, 64)
          : typeof obj.reqId === "string"
            ? sanitizeSingleLineText(obj.reqId, 64)
            : null;

      const ts = safeTimestamp(
        typeof obj.time === "number" || typeof obj.time === "string" ? obj.time : row.ts,
      );
      const category = classifyContainerCategory(source);
      const severity: ErrorIssueSeverity =
        (level !== null && level >= 60) ||
        (statusCode !== null && statusCode >= 502) ||
        /unhandled|fatal|econnrefused|database.*unavailable|prisma.*init/i.test(
          `${msg} ${errMessage} ${errName ?? ""}`,
        )
          ? "critical"
          : "error";

      const coreMsg = sanitizeSingleLineText(
        errMessage || msg || errName || "Unhandled server error",
        240,
      );
      const endpointPart = method && cleanPath ? `${method} ${cleanPath}` : cleanPath || "";
      const titleParts = [
        errName || (statusCode ? `HTTP ${statusCode}` : "Server Error"),
        endpointPart ? `— ${endpointPart}` : coreMsg ? `— ${coreMsg.slice(0, 80)}` : "",
      ].filter(Boolean);

      return {
        timestamp: ts,
        source,
        service,
        category,
        severity,
        errorName: errName ? sanitizeSingleLineText(errName, 80) : null,
        message: coreMsg,
        title: sanitizeSingleLineText(titleParts.join(" "), 160),
        method,
        path: cleanPath,
        statusCode,
        requestId,
        stackPreview: redactMultilineStack(
          typeof errObj?.stack === "string"
            ? errObj.stack
            : typeof obj.stack === "string"
              ? obj.stack
              : null,
        ),
        rawLine: redactedLine,
        eventKey: computeEventKey(ts, source, rawLine),
      };
    } catch {
      // Fall through to plain-text parsing
    }
  }

  const ts = safeTimestamp(row.ts);

  // 2. Nginx access log 5xx matcher
  const nginxAccessMatch = rawLine.match(
    /"(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+([^\s"]+)\s+HTTP\/[0-9.]+"\s+(5\d{2})\s+/i,
  );
  if (nginxAccessMatch) {
    const method = nginxAccessMatch[1].toUpperCase();
    const cleanPath = normalizeUrlPath(nginxAccessMatch[2]);
    const statusCode = Number(nginxAccessMatch[3]);
    const severity: ErrorIssueSeverity = statusCode >= 502 ? "critical" : "error";
    const msg = `Nginx upstream returned HTTP ${statusCode} for ${method} ${cleanPath ?? "/"}`;
    return {
      timestamp: ts,
      source: service === "nginx" ? source : "nginx",
      service: "nginx",
      category: "nginx-5xx",
      severity,
      errorName: `HTTP_${statusCode}`,
      message: sanitizeSingleLineText(msg, 240),
      title: sanitizeSingleLineText(`HTTP ${statusCode} — ${method} ${cleanPath ?? "/"}`, 160),
      method,
      path: cleanPath,
      statusCode,
      requestId: null,
      stackPreview: null,
      rawLine: redactedLine,
      eventKey: computeEventKey(ts, source, rawLine),
    };
  }

  // 3. Nginx error log matcher ([error], [crit], [alert], [emerg])
  if (/\[(error|crit|alert|emerg)\]/i.test(rawLine) && (service === "nginx" || /nginx|upstream/i.test(rawLine))) {
    const isCrit = /\[(crit|alert|emerg)\]|connect\(\) failed|upstream timed out|no live upstreams/i.test(
      rawLine,
    );
    const reqMatch = rawLine.match(/request:\s*"(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+([^\s"]+)/i);
    const cleanPath = reqMatch ? normalizeUrlPath(reqMatch[2]) : null;
    const method = reqMatch ? reqMatch[1].toUpperCase() : null;
    const msgBody = rawLine.replace(/^\d{4}\/\d{2}\/\d{2}\s+\d{2}:\d{2}:\d{2}\s+\[\w+\]\s+\d+#\d+:\s+(?:\*\d+\s+)?/, "");
    return {
      timestamp: ts,
      source: source === "unknown" ? "nginx" : source,
      service: "nginx",
      category: "nginx-error",
      severity: isCrit ? "critical" : "error",
      errorName: isCrit ? "NginxUpstreamError" : "NginxError",
      message: sanitizeSingleLineText(msgBody, 240),
      title: sanitizeSingleLineText(
        cleanPath ? `Nginx Error — ${method ?? ""} ${cleanPath}` : `Nginx Error — ${msgBody.slice(0, 90)}`,
        160,
      ),
      method,
      path: cleanPath,
      statusCode: null,
      requestId: null,
      stackPreview: null,
      rawLine: redactedLine,
      eventKey: computeEventKey(ts, source, rawLine),
    };
  }

  // 4. Plain-text NestJS / Node error lines
  if (
    /\sWARN\s+\[/i.test(rawLine) ||
    /\sLOG\s+\[/i.test(rawLine) ||
    /\bINFO\b/i.test(rawLine.slice(0, 48))
  ) {
    return null;
  }

  const looksLikeTextError =
    /\sERROR\s+\[/i.test(rawLine) ||
    /\b(UnhandledPromiseRejection|UncaughtException|TypeError|ReferenceError|RangeError|SyntaxError|PrismaClient\w*Error|ECONNREFUSED|ETIMEDOUT|ENOTFOUND)\b/.test(
      rawLine,
    ) ||
    /\b(FATAL|CRITICAL):/i.test(rawLine);

  if (!looksLikeTextError) {
    return null;
  }

  const errClassMatch = rawLine.match(
    /\b(UnhandledPromiseRejection|TypeError|ReferenceError|RangeError|SyntaxError|PrismaClient\w*Error|[A-Z][a-zA-Z0-9]+Exception)\b/,
  );
  const errorName = errClassMatch ? errClassMatch[1] : null;
  const category = classifyContainerCategory(source);
  const severity: ErrorIssueSeverity =
    /FATAL|CRITICAL|UnhandledPromiseRejection|UncaughtException|ECONNREFUSED|PrismaClient/i.test(
      rawLine,
    )
      ? "critical"
      : "error";

  const cleanMsg = sanitizeSingleLineText(rawLine, 240);
  return {
    timestamp: ts,
    source,
    service,
    category,
    severity,
    errorName,
    message: cleanMsg,
    title: sanitizeSingleLineText(
      errorName ? `${errorName} — ${cleanMsg.slice(0, 90)}` : cleanMsg.slice(0, 120),
      160,
    ),
    method: null,
    path: null,
    statusCode: null,
    requestId: null,
    stackPreview: null,
    rawLine: redactedLine,
    eventKey: computeEventKey(ts, source, rawLine),
  };
}

export function buildErrorSummary(
  issues: TrackedErrorIssue[],
  meta: {
    lastIngestedAt: string | null;
    sourceMode: ErrorSummaryState["sourceMode"];
    ingestError: string | null;
  },
  nowMs = Date.now(),
): ErrorSummaryState {
  let openCount = 0;
  let acknowledgedCount = 0;
  let resolvedCount = 0;
  let ignoredCount = 0;
  let criticalOpenCount = 0;
  let last24hOccurrences = 0;

  for (const issue of issues) {
    if (issue.status === "open") {
      openCount += 1;
      if (issue.severity === "critical") criticalOpenCount += 1;
    } else if (issue.status === "acknowledged") {
      acknowledgedCount += 1;
      if (issue.severity === "critical") criticalOpenCount += 1;
    } else if (issue.status === "resolved") {
      resolvedCount += 1;
    } else {
      ignoredCount += 1;
    }

    const lastMs = Date.parse(issue.lastSeenAt);
    if (Number.isFinite(lastMs) && nowMs - lastMs <= ONE_DAY_MS) {
      // Count distinct recent sample occurrences or total occurrences if entire lifespan is <= 24h
      const firstMs = Date.parse(issue.firstSeenAt);
      if (Number.isFinite(firstMs) && nowMs - firstMs <= ONE_DAY_MS) {
        last24hOccurrences += issue.occurrenceCount;
      } else {
        const recentSamples = issue.samples.filter((s) => {
          const ms = Date.parse(s.timestamp);
          return Number.isFinite(ms) && nowMs - ms <= ONE_DAY_MS;
        }).length;
        last24hOccurrences += Math.max(1, recentSamples);
      }
    }
  }

  return {
    totalTracked: issues.length,
    openCount,
    acknowledgedCount,
    resolvedCount,
    ignoredCount,
    criticalOpenCount,
    last24hOccurrences,
    lastIngestedAt: meta.lastIngestedAt,
    sourceMode: meta.sourceMode,
    ingestError: meta.ingestError,
  };
}

const STATUS_WEIGHT: Record<ErrorIssueStatus, number> = {
  open: 0,
  acknowledged: 1,
  resolved: 2,
  ignored: 3,
};

const SEVERITY_WEIGHT: Record<ErrorIssueSeverity, number> = {
  critical: 0,
  error: 1,
  warn: 2,
};

export function sortTrackedIssues(issues: TrackedErrorIssue[]): TrackedErrorIssue[] {
  return [...issues].sort((a, b) => {
    const statusDiff = STATUS_WEIGHT[a.status] - STATUS_WEIGHT[b.status];
    if (statusDiff !== 0) return statusDiff;
    const sevDiff = SEVERITY_WEIGHT[a.severity] - SEVERITY_WEIGHT[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt);
  });
}

export function selectRecentSnapshotErrors(issues: TrackedErrorIssue[], max = 15): TrackedErrorIssue[] {
  return sortTrackedIssues(issues).slice(0, max);
}

async function ensureStateDir(stateDir: string): Promise<void> {
  await fsp.mkdir(stateDir, { recursive: true, mode: 0o750 });
  try {
    await fsp.chmod(stateDir, 0o750);
  } catch {
    // Non-POSIX OS
  }
}

async function readErrorsFile(stateDir: string): Promise<PersistedErrorsFile> {
  const filePath = path.join(stateDir, ERRORS_FILE_NAME);
  try {
    const raw = await fsp.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistedErrorsFile>;
    const issues = Array.isArray(parsed.issues) ? parsed.issues : [];
    return {
      version: 1,
      lastIngestedAt: typeof parsed.lastIngestedAt === "string" ? parsed.lastIngestedAt : null,
      lastIngestedMs: typeof parsed.lastIngestedMs === "number" ? parsed.lastIngestedMs : null,
      sourceMode:
        parsed.sourceMode === "loki" ||
        parsed.sourceMode === "docker" ||
        parsed.sourceMode === "mixed" ||
        parsed.sourceMode === "idle"
          ? parsed.sourceMode
          : "idle",
      ingestError: typeof parsed.ingestError === "string" ? parsed.ingestError : null,
      issues: sortTrackedIssues(issues),
    };
  } catch {
    return {
      version: 1,
      lastIngestedAt: null,
      lastIngestedMs: null,
      sourceMode: "idle",
      ingestError: null,
      issues: [],
    };
  }
}

async function writeErrorsFileAtomic(stateDir: string, payload: PersistedErrorsFile): Promise<void> {
  await ensureStateDir(stateDir);
  const filePath = path.join(stateDir, ERRORS_FILE_NAME);
  const tmpPath = path.join(stateDir, `${ERRORS_FILE_NAME}.tmp.${process.pid}.${Date.now()}`);
  await fsp.writeFile(tmpPath, JSON.stringify(payload, null, 2), { encoding: "utf8", mode: 0o600 });
  await fsp.rename(tmpPath, filePath);
  try {
    await fsp.chmod(filePath, 0o600);
  } catch {
    // Non-POSIX OS
  }
}

function pruneStoredIssues(issues: TrackedErrorIssue[]): TrackedErrorIssue[] {
  if (issues.length <= MAX_STORED_ISSUES) return sortTrackedIssues(issues);

  const active = issues
    .filter((i) => i.status === "open" || i.status === "acknowledged")
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));
  const archived = issues
    .filter((i) => i.status === "resolved" || i.status === "ignored")
    .sort((a, b) => Date.parse(b.lastSeenAt) - Date.parse(a.lastSeenAt));

  if (active.length >= MAX_STORED_ISSUES) {
    return sortTrackedIssues(active.slice(0, MAX_STORED_ISSUES));
  }
  const remainingSlots = MAX_STORED_ISSUES - active.length;
  return sortTrackedIssues([...active, ...archived.slice(0, remainingSlots)]);
}

export async function loadErrorStore(stateDir: string): Promise<ErrorStoreSnapshot> {
  const file = await readErrorsFile(stateDir);
  getSeenKeySet(stateDir, file.issues);
  return {
    issues: file.issues,
    summary: buildErrorSummary(file.issues, {
      lastIngestedAt: file.lastIngestedAt,
      sourceMode: file.sourceMode,
      ingestError: file.ingestError,
    }),
    lastIngestedMs: file.lastIngestedMs,
  };
}

export function ingestErrorCandidates(
  stateDir: string,
  candidates: ErrorCandidate[],
  meta: {
    sourceMode: ErrorSummaryState["sourceMode"];
    ingestError: string | null;
    ingestedMs?: number;
  },
): Promise<ErrorStoreSnapshot> {
  return enqueueErrorWrite(stateDir, async () => {
    const file = await readErrorsFile(stateDir);
    const seenKeys = getSeenKeySet(stateDir, file.issues);
    const byFingerprint = new Map<string, TrackedErrorIssue>();
    for (const issue of file.issues) {
      byFingerprint.set(issue.fingerprint, { ...issue, sources: [...issue.sources], samples: [...issue.samples] });
    }

    const nowMs = meta.ingestedMs ?? Date.now();
    const nowIso = new Date(nowMs).toISOString();

    for (const cand of candidates) {
      if (seenKeys.has(cand.eventKey)) {
        continue;
      }
      rememberSeenKey(seenKeys, cand.eventKey);

      const fp = computeIssueFingerprint({
        category: cand.category,
        service: cand.service,
        statusCode: cand.statusCode,
        method: cand.method,
        path: cand.path,
        errorName: cand.errorName,
        message: cand.message,
      });

      const sample: ErrorSampleEvent = {
        eventKey: cand.eventKey,
        timestamp: cand.timestamp,
        source: cand.source,
        line: cand.rawLine,
        requestId: cand.requestId,
        statusCode: cand.statusCode,
        method: cand.method,
        path: cand.path,
      };

      const existing = byFingerprint.get(fp);
      if (!existing) {
        byFingerprint.set(fp, {
          id: fp.slice(0, 12),
          fingerprint: fp,
          title: cand.title,
          message: cand.message,
          severity: cand.severity,
          category: cand.category,
          service: cand.service,
          sources: [cand.source],
          latestSource: cand.source,
          status: "open",
          occurrenceCount: 1,
          firstSeenAt: cand.timestamp,
          lastSeenAt: cand.timestamp,
          statusCode: cand.statusCode,
          method: cand.method,
          path: cand.path,
          errorName: cand.errorName,
          stackPreview: cand.stackPreview,
          samples: [sample],
          acknowledgedAt: null,
          acknowledgedBy: null,
          resolvedAt: null,
          resolvedBy: null,
          note: null,
          reopenedCount: 0,
        });
        continue;
      }

      if (existing.samples.some((s) => s.eventKey === cand.eventKey)) {
        continue;
      }

      existing.occurrenceCount += 1;
      if (Date.parse(cand.timestamp) < Date.parse(existing.firstSeenAt)) {
        existing.firstSeenAt = cand.timestamp;
      }
      if (Date.parse(cand.timestamp) >= Date.parse(existing.lastSeenAt)) {
        existing.lastSeenAt = cand.timestamp;
        existing.latestSource = cand.source;
      }
      if (!existing.sources.includes(cand.source)) {
        existing.sources.push(cand.source);
      }
      if (cand.severity === "critical" && existing.severity !== "critical") {
        existing.severity = "critical";
      }
      if (!existing.stackPreview && cand.stackPreview) {
        existing.stackPreview = cand.stackPreview;
      }
      existing.samples = [sample, ...existing.samples]
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
        .slice(0, MAX_SAMPLES_PER_ISSUE);

      // Reopen resolved issue if a strictly newer occurrence arrives after resolution
      if (existing.status === "resolved") {
        const resolvedMs = existing.resolvedAt ? Date.parse(existing.resolvedAt) : 0;
        if (Date.parse(cand.timestamp) > resolvedMs) {
          existing.status = "open";
          existing.reopenedCount += 1;
        }
      }
    }

    const nextIssues = pruneStoredIssues(Array.from(byFingerprint.values()));
    const nextFile: PersistedErrorsFile = {
      version: 1,
      lastIngestedAt: nowIso,
      lastIngestedMs: nowMs,
      sourceMode: meta.sourceMode,
      ingestError: meta.ingestError,
      issues: nextIssues,
    };

    await writeErrorsFileAtomic(stateDir, nextFile);

    return {
      issues: nextIssues,
      summary: buildErrorSummary(nextIssues, {
        lastIngestedAt: nowIso,
        sourceMode: meta.sourceMode,
        ingestError: meta.ingestError,
      }),
      lastIngestedMs: nowMs,
    };
  });
}

export function updateTrackedErrorStatus(
  stateDir: string,
  input: {
    id: string;
    status: ErrorIssueStatus;
    actor: string;
    note?: string;
  },
): Promise<{
  issue: TrackedErrorIssue;
  snapshot: ErrorStoreSnapshot;
} | null> {
  return enqueueErrorWrite(stateDir, async () => {
    const file = await readErrorsFile(stateDir);
    const idx = file.issues.findIndex((i) => i.id === input.id || i.fingerprint === input.id);
    if (idx === -1) return null;

    const nowIso = new Date().toISOString();
    const target = { ...file.issues[idx] };
    target.status = input.status;
    if (input.note !== undefined) {
      const cleanNote = sanitizeSingleLineText(input.note, 300);
      target.note = cleanNote || null;
    }

    if (input.status === "acknowledged") {
      target.acknowledgedAt = nowIso;
      target.acknowledgedBy = input.actor;
    } else if (input.status === "resolved") {
      target.resolvedAt = nowIso;
      target.resolvedBy = input.actor;
    } else if (input.status === "open") {
      target.resolvedAt = null;
      target.resolvedBy = null;
    }

    const updatedIssues = sortTrackedIssues(
      file.issues.map((item, i) => (i === idx ? target : item)),
    );
    const nextFile: PersistedErrorsFile = {
      ...file,
      issues: updatedIssues,
    };
    await writeErrorsFileAtomic(stateDir, nextFile);

    return {
      issue: target,
      snapshot: {
        issues: updatedIssues,
        summary: buildErrorSummary(updatedIssues, {
          lastIngestedAt: file.lastIngestedAt,
          sourceMode: file.sourceMode,
          ingestError: file.ingestError,
        }),
        lastIngestedMs: file.lastIngestedMs,
      },
    };
  });
}

export function clearResolvedTrackedErrors(stateDir: string): Promise<{
  removedCount: number;
  snapshot: ErrorStoreSnapshot;
}> {
  return enqueueErrorWrite(stateDir, async () => {
    const file = await readErrorsFile(stateDir);
    const kept = file.issues.filter((i) => i.status === "open" || i.status === "acknowledged");
    const removedCount = file.issues.length - kept.length;
    const sorted = sortTrackedIssues(kept);

    const nextFile: PersistedErrorsFile = {
      ...file,
      issues: sorted,
    };
    await writeErrorsFileAtomic(stateDir, nextFile);

    return {
      removedCount,
      snapshot: {
        issues: sorted,
        summary: buildErrorSummary(sorted, {
          lastIngestedAt: file.lastIngestedAt,
          sourceMode: file.sourceMode,
          ingestError: file.ingestError,
        }),
        lastIngestedMs: file.lastIngestedMs,
      },
    };
  });
}
