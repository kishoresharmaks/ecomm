import type {
  BackupState,
  ErrorIssueStatus,
  ErrorSummaryState,
  OpenApiEndpointItem,
  PortalSnapshot,
  SecurityState,
  TrackedErrorIssue,
} from "../shared/types.js";

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: "same-origin",
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // non-json error response
  }
  if (!res.ok) {
    const errMsg =
      (parsed && typeof parsed === "object" && "error" in parsed
        ? String((parsed as { error: unknown }).error)
        : null) || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

export function fetchSnapshot(): Promise<PortalSnapshot> {
  return requestJson<PortalSnapshot>("/api/snapshot");
}

export function refreshBackups(): Promise<{ ok: boolean; backups: BackupState }> {
  return requestJson("/api/backups/refresh", { method: "POST" });
}

export function runBackupNow(): Promise<{
  ok: boolean;
  started: boolean;
  alreadyRunning: boolean;
  unit: string;
}> {
  return requestJson("/api/backups/run", { method: "POST" });
}

export function runRestoreTestNow(): Promise<{
  ok: boolean;
  started: boolean;
  alreadyRunning: boolean;
  unit: string;
}> {
  return requestJson("/api/backups/restore-test", { method: "POST" });
}

export function fetchSnapshotFiles(snapshotId: string): Promise<{
  snapshotId: string;
  entries: Array<{ path: string; type: string; size: number; mtime: string }>;
  truncated: boolean;
}> {
  return requestJson(`/api/backups/files?snapshotId=${encodeURIComponent(snapshotId)}`);
}

export function refreshSecurity(): Promise<{ ok: boolean; security: SecurityState }> {
  return requestJson("/api/security/refresh", { method: "POST" });
}

export function blockIpInCsf(
  ip: string,
  comment: string,
): Promise<{ ok: boolean; ip: string; security: SecurityState }> {
  return requestJson("/api/security/csf/block", {
    method: "POST",
    body: JSON.stringify({ ip, comment }),
  });
}

export function unblockIpInCsf(
  ip: string,
): Promise<{ ok: boolean; ip: string; security: SecurityState }> {
  return requestJson("/api/security/csf/unblock", {
    method: "POST",
    body: JSON.stringify({ ip }),
  });
}

export function restartContainer(name: string): Promise<{ ok: boolean; name: string }> {
  return requestJson(`/api/containers/${encodeURIComponent(name)}/restart`, {
    method: "POST",
  });
}

export function fetchLogs(params: {
  source: "auto" | "loki" | "docker";
  container: string;
  search: string;
  minutes: number;
  limit: number;
}): Promise<{
  source: "loki" | "docker";
  lines: Array<{ ts: string; stream: string; line: string }>;
  lokiError: string | null;
}> {
  const qs = new URLSearchParams({
    source: params.source,
    container: params.container,
    search: params.search,
    minutes: String(params.minutes),
    limit: String(params.limit),
  });
  return requestJson(`/api/logs?${qs.toString()}`);
}

export function fetchOpenApiCatalog(): Promise<{
  specPath: string;
  count: number;
  endpoints: OpenApiEndpointItem[];
  error: string | null;
}> {
  return requestJson("/api/openapi");
}

export function fetchTrackedErrors(params: {
  status?: string;
  severity?: string;
  source?: string;
  q?: string;
  limit?: number;
}): Promise<{
  summary: ErrorSummaryState;
  filteredTotal: number;
  issues: TrackedErrorIssue[];
}> {
  const qs = new URLSearchParams();
  if (params.status) qs.set("status", params.status);
  if (params.severity) qs.set("severity", params.severity);
  if (params.source) qs.set("source", params.source);
  if (params.q) qs.set("q", params.q);
  if (params.limit) qs.set("limit", String(params.limit));
  return requestJson(`/api/errors?${qs.toString()}`);
}

export function syncTrackedErrorsNow(): Promise<{
  ok: boolean;
  summary: ErrorSummaryState;
  issues: TrackedErrorIssue[];
}> {
  return requestJson("/api/errors/sync", { method: "POST" });
}

export function updateTrackedErrorStatusApi(
  id: string,
  status: ErrorIssueStatus,
  note?: string,
): Promise<{
  ok: boolean;
  issue: TrackedErrorIssue;
  summary: ErrorSummaryState;
}> {
  return requestJson("/api/errors/status", {
    method: "POST",
    body: JSON.stringify({ id, status, ...(note !== undefined ? { note } : {}) }),
  });
}

export function clearResolvedErrorsApi(): Promise<{
  ok: boolean;
  removedCount: number;
  summary: ErrorSummaryState;
}> {
  return requestJson("/api/errors/clear-resolved", { method: "POST" });
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return "--";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / 1024 ** idx;
  return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[idx]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "--";
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s % 60}s`;
  return `${s}s`;
}

export function formatUnixTs(tsSeconds: number | null | undefined): string {
  if (!tsSeconds || !Number.isFinite(tsSeconds)) return "Never";
  return new Date(tsSeconds * 1000).toLocaleString();
}

export function formatIsoTime(iso: string | null | undefined): string {
  if (!iso) return "--";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString();
}
