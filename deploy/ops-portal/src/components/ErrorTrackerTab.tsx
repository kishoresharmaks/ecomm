import {
  AlertOctagon,
  Bug,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  ErrorIssueSeverity,
  ErrorIssueStatus,
  ErrorSummaryState,
  TrackedErrorIssue,
} from "../../shared/types.js";
import {
  clearResolvedErrorsApi,
  fetchTrackedErrors,
  formatIsoTime,
  syncTrackedErrorsNow,
  updateTrackedErrorStatusApi,
} from "../api.js";
import type { ConfirmState } from "./ConfirmModal.js";

function SeverityBadge({ severity }: { severity: ErrorIssueSeverity }) {
  if (severity === "critical") {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-400">
        CRITICAL
      </span>
    );
  }
  if (severity === "error") {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-orange-500/40 bg-orange-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-orange-600 dark:text-orange-400">
        ERROR
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400">
      WARN
    </span>
  );
}

function IssueStatusBadge({ status }: { status: ErrorIssueStatus }) {
  if (status === "open") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-400">
        OPEN
      </span>
    );
  }
  if (status === "acknowledged") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-amber-600 dark:text-amber-400">
        ACKNOWLEDGED
      </span>
    );
  }
  if (status === "resolved") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-emerald-600 dark:text-emerald-400">
        RESOLVED
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-zinc-400/30 bg-zinc-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-zinc-500">
      IGNORED
    </span>
  );
}

export function ErrorTrackerTab({
  summary: liveSummary,
  recentErrors,
  onConfirm,
  onToast,
  onRefreshState,
}: {
  summary: ErrorSummaryState;
  recentErrors: TrackedErrorIssue[];
  onConfirm: (state: ConfirmState) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onRefreshState: () => void;
}) {
  const [statusFilter, setStatusFilter] = useState<"all" | ErrorIssueStatus>("open");
  const [severityFilter, setSeverityFilter] = useState<"all" | ErrorIssueSeverity>("all");
  const [sourceFilter, setSourceFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [issues, setIssues] = useState<TrackedErrorIssue[]>(() =>
    recentErrors.filter((i) => i.status === "open"),
  );
  const [summary, setSummary] = useState<ErrorSummaryState>(liveSummary);
  const [selectedId, setSelectedId] = useState<string | null>(
    () => recentErrors[0]?.id ?? null,
  );
  const [noteInput, setNoteInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [mutating, setMutating] = useState(false);
  const [loadErr, setLoadErr] = useState<string | null>(null);

  useEffect(() => {
    setSummary(liveSummary);
  }, [liveSummary]);

  const loadIssues = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTrackedErrors({
        status: statusFilter,
        severity: severityFilter,
        source: sourceFilter,
        q: search,
        limit: 200,
      });
      setIssues(res.issues);
      setSummary(res.summary);
      setLoadErr(null);
      setSelectedId((curr) =>
        curr && res.issues.some((item) => item.id === curr)
          ? curr
          : (res.issues[0]?.id ?? null),
      );
    } catch (err) {
      setLoadErr(err instanceof Error ? err.message : "Failed to load tracked errors");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, severityFilter, sourceFilter, search]);

  useEffect(() => {
    void loadIssues();
  }, [loadIssues, liveSummary.lastIngestedAt, liveSummary.totalTracked]);

  const selectedIssue = useMemo(
    () => issues.find((i) => i.id === selectedId) ?? issues[0] ?? null,
    [issues, selectedId],
  );

  useEffect(() => {
    setNoteInput(selectedIssue?.note ?? "");
  }, [selectedIssue?.id, selectedIssue?.note]);

  async function handleSyncNow() {
    if (syncing) return;
    setSyncing(true);
    try {
      const res = await syncTrackedErrorsNow();
      setSummary(res.summary);
      onRefreshState();
      await loadIssues();
      onToast(
        `Error tracker synced (${res.summary.openCount} open / ${res.summary.totalTracked} stored).`,
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Sync failed", true);
    } finally {
      setSyncing(false);
    }
  }

  async function handleStatusChange(id: string, nextStatus: ErrorIssueStatus) {
    if (mutating) return;
    setMutating(true);
    try {
      const res = await updateTrackedErrorStatusApi(id, nextStatus, noteInput);
      setSummary(res.summary);
      onRefreshState();
      await loadIssues();
      onToast(`Issue ${id} marked as ${nextStatus}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to update error status", true);
    } finally {
      setMutating(false);
    }
  }

  function handleClearArchived() {
    const archivedCount = summary.resolvedCount + summary.ignoredCount;
    onConfirm({
      title: "Purge Resolved & Ignored Errors?",
      actionLabel: "Clear Archived Issues",
      target: `errors.json (${archivedCount} archived issues)`,
      description:
        "Permanently removes resolved and ignored error records from persistent storage on disk. Active open and acknowledged issues remain untouched.",
      confirmLabel: "Purge Archived",
      tone: "danger",
      onConfirm: async () => {
        const res = await clearResolvedErrorsApi();
        setSummary(res.summary);
        onRefreshState();
        await loadIssues();
        onToast(`Purged ${res.removedCount} archived tracked errors.`);
      },
    });
  }

  const archivedCount = summary.resolvedCount + summary.ignoredCount;

  return (
    <div className="space-y-5">
      {/* Persistent Store Summary KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Open Errors</span>
            <Bug className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {summary.openCount}
          </div>
          <div className="mt-1 font-mono text-[11px] text-rose-500">
            {summary.criticalOpenCount} critical active
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Acknowledged</span>
            <Eye className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {summary.acknowledgedCount}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">Under active investigation</div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>24h Occurrences</span>
            <AlertOctagon className="h-4 w-4 text-orange-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {summary.last24hOccurrences}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            Deduplicated across containers
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Resolved / Ignored</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {archivedCount}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {summary.resolvedCount} resolved · {summary.ignoredCount} ignored
          </div>
        </div>

        <div className="col-span-2 rounded-xl border border-zinc-200 bg-white p-4 sm:col-span-1 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Persistent Store</span>
            <Clock className="h-4 w-4 text-sky-500" />
          </div>
          <div className="mt-1.5 font-mono text-sm font-semibold text-zinc-900 dark:text-zinc-50">
            INGEST: {summary.sourceMode.toUpperCase()}
          </div>
          <div className="mt-1 truncate font-mono text-[11px] text-zinc-500">
            Last sync: {formatIsoTime(summary.lastIngestedAt)}
          </div>
        </div>
      </div>

      {summary.ingestError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 font-mono text-xs text-amber-700 dark:text-amber-300">
          Ingestion fallback note: {summary.ingestError}
        </div>
      )}

      {loadErr && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2 font-mono text-xs text-rose-600 dark:text-rose-400">
          {loadErr}
        </div>
      )}

      {/* Filter & Action Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: "open", label: `Open (${summary.openCount})` },
              { id: "acknowledged", label: `Ack (${summary.acknowledgedCount})` },
              { id: "resolved", label: `Resolved (${summary.resolvedCount})` },
              { id: "ignored", label: `Ignored (${summary.ignoredCount})` },
              { id: "all", label: `All (${summary.totalTracked})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] font-medium transition-colors ${
                statusFilter === item.id
                  ? "border-sky-500 bg-sky-500/15 text-sky-700 dark:text-sky-300"
                  : "border-zinc-200 bg-zinc-50 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
              }`}
            >
              {item.label}
            </button>
          ))}

          <select
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value as "all" | ErrorIssueSeverity)}
            aria-label="Severity filter"
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="error">Error</option>
            <option value="warn">Warn</option>
          </select>

          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Service source filter"
            className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 font-mono text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
          >
            <option value="all">All Services</option>
            <option value="indihub-api">indihub-api</option>
            <option value="indihub-worker">indihub-worker</option>
            <option value="nginx">nginx</option>
            <option value="infra-probe">infra-probe</option>
            <option value="backup">backup</option>
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search message, endpoint, id..."
              className="w-56 rounded-lg border border-zinc-200 bg-zinc-50 py-1 pr-2.5 pl-8 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSyncNow()}
            disabled={syncing || loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-500/20 disabled:opacity-50 dark:text-sky-300"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync Errors Now"}
          </button>

          {archivedCount > 0 && (
            <button
              type="button"
              onClick={handleClearArchived}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Purge Archived
            </button>
          )}
        </div>
      </div>

      {/* Master-Detail Error Issue Tracker */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Deduplicated Issues List */}
        <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white lg:col-span-5 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800/80">
            <span className="font-mono text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              Tracked Issues ({issues.length})
            </span>
            <span className="font-mono text-[10px] text-zinc-500">Stored in errors.json</span>
          </div>

          <div className="max-h-[640px] divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800/80">
            {issues.length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                {loading
                  ? "Loading tracked errors..."
                  : "No errors recorded for this filter. System is clean."}
              </div>
            ) : (
              issues.map((issue) => {
                const isSelected = selectedIssue?.id === issue.id;
                return (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => setSelectedId(issue.id)}
                    className={`block w-full px-4 py-3 text-left transition-colors ${
                      isSelected
                        ? "bg-sky-500/10 dark:bg-sky-500/10"
                        : "hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <SeverityBadge severity={issue.severity} />
                        <IssueStatusBadge status={issue.status} />
                        {issue.reopenedCount > 0 && (
                          <span className="rounded border border-rose-500/30 bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-500">
                            REOPENED x{issue.reopenedCount}
                          </span>
                        )}
                      </div>
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
                        {issue.occurrenceCount}x
                      </span>
                    </div>

                    <div className="mt-1.5 line-clamp-2 text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                      {issue.title}
                    </div>

                    <div className="mt-1 line-clamp-1 font-mono text-[11px] text-zinc-500">
                      {issue.message}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-zinc-500">
                      <span className="text-sky-600 dark:text-sky-400">
                        {issue.service} · {issue.id}
                      </span>
                      <span>Last: {formatIsoTime(issue.lastSeenAt)}</span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* Right: Structured Issue Inspector & Triage */}
        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-7 dark:border-zinc-800/80 dark:bg-[#111114]">
          {!selectedIssue ? (
            <div className="flex h-full min-h-[360px] flex-col items-center justify-center p-8 text-center text-xs text-zinc-500">
              <Bug className="mb-2 h-8 w-8 text-zinc-400" />
              Select an issue from the left list to inspect stack trace, endpoint telemetry, and resolution controls.
            </div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {/* Issue Header & Lifecycle Actions */}
              <div className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SeverityBadge severity={selectedIssue.severity} />
                      <IssueStatusBadge status={selectedIssue.status} />
                      <span className="font-mono text-[11px] text-zinc-500">
                        ID: {selectedIssue.id}
                      </span>
                      <span className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                        {selectedIssue.category}
                      </span>
                    </div>
                    <h3 className="mt-2 text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                      {selectedIssue.title}
                    </h3>
                    <p className="mt-1 font-mono text-xs break-all text-zinc-600 dark:text-zinc-300">
                      {selectedIssue.message}
                    </p>
                  </div>

                  <div className="text-right font-mono text-xs">
                    <div className="text-lg font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
                      {selectedIssue.occurrenceCount} events
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      First: {formatIsoTime(selectedIssue.firstSeenAt)}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Last: {formatIsoTime(selectedIssue.lastSeenAt)}
                    </div>
                  </div>
                </div>

                {/* Metadata Grid */}
                <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-lg border border-zinc-200/80 bg-zinc-50 p-3 font-mono text-[11px] sm:grid-cols-4 dark:border-zinc-800 dark:bg-zinc-900/50">
                  <div>
                    <div className="text-[10px] text-zinc-500">Service / Slots</div>
                    <div className="mt-0.5 truncate text-zinc-900 dark:text-zinc-100">
                      {selectedIssue.sources.join(", ")}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500">Error Class</div>
                    <div className="mt-0.5 truncate text-zinc-900 dark:text-zinc-100">
                      {selectedIssue.errorName || "--"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500">HTTP Status</div>
                    <div className="mt-0.5 text-zinc-900 dark:text-zinc-100">
                      {selectedIssue.statusCode ?? "--"}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-zinc-500">Endpoint</div>
                    <div className="mt-0.5 truncate text-zinc-900 dark:text-zinc-100">
                      {selectedIssue.method || selectedIssue.path
                        ? `${selectedIssue.method ?? ""} ${selectedIssue.path ?? ""}`.trim()
                        : "--"}
                    </div>
                  </div>
                </div>

                {/* Operator Triage Bar */}
                <div className="mt-4 space-y-2.5">
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={noteInput}
                      onChange={(e) => setNoteInput(e.target.value)}
                      placeholder="Add root-cause or deployment fix note..."
                      maxLength={300}
                      className="min-w-[220px] flex-1 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {selectedIssue.status !== "acknowledged" && (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => void handleStatusChange(selectedIssue.id, "acknowledged")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Acknowledge
                      </button>
                    )}

                    {selectedIssue.status !== "resolved" && (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => void handleStatusChange(selectedIssue.id, "resolved")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Mark Resolved
                      </button>
                    )}

                    {selectedIssue.status !== "ignored" && (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => void handleStatusChange(selectedIssue.id, "ignored")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Ignore
                      </button>
                    )}

                    {selectedIssue.status !== "open" && (
                      <button
                        type="button"
                        disabled={mutating}
                        onClick={() => void handleStatusChange(selectedIssue.id, "open")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-500/20 disabled:opacity-50 dark:text-rose-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reopen
                      </button>
                    )}
                  </div>

                  {(selectedIssue.resolvedBy || selectedIssue.acknowledgedBy) && (
                    <div className="font-mono text-[11px] text-zinc-500">
                      {selectedIssue.resolvedBy &&
                        `Resolved by ${selectedIssue.resolvedBy} (${formatIsoTime(selectedIssue.resolvedAt)})`}
                      {selectedIssue.acknowledgedBy &&
                        !selectedIssue.resolvedBy &&
                        `Acknowledged by ${selectedIssue.acknowledgedBy} (${formatIsoTime(selectedIssue.acknowledgedAt)})`}
                    </div>
                  )}
                </div>
              </div>

              {/* Stack Trace Preview (when captured) */}
              {selectedIssue.stackPreview && (
                <div className="p-4">
                  <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    Stack Trace Preview (Secrets Redacted)
                  </div>
                  <pre className="max-h-52 overflow-auto rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-rose-200">
                    {selectedIssue.stackPreview}
                  </pre>
                </div>
              )}

              {/* Recent Occurrence Samples */}
              <div className="p-4">
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  Recent Captured Occurrences ({selectedIssue.samples.length})
                </div>
                <div className="max-h-64 divide-y divide-zinc-800 overflow-y-auto rounded-lg border border-zinc-800 bg-zinc-950 font-mono text-[11px]">
                  {selectedIssue.samples.map((sample) => (
                    <div key={sample.eventKey} className="space-y-1 px-3 py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-zinc-400">
                        <span>
                          {formatIsoTime(sample.timestamp)} ·{" "}
                          <span className="text-sky-400">{sample.source}</span>
                        </span>
                        {sample.requestId && (
                          <span className="text-zinc-500">req:{sample.requestId}</span>
                        )}
                      </div>
                      <div className="break-all text-zinc-200">{sample.line}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
