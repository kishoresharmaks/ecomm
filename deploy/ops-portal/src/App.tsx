import {
  Activity,
  AlertTriangle,
  Box,
  Bug,
  ChevronDown,
  ChevronUp,
  Cloud,
  Command,
  FileCode2,
  History,
  Moon,
  Radio,
  RefreshCw,
  ScrollText,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TerminalSquare,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { PortalSnapshot } from "../shared/types.js";
import { fetchSnapshot, formatIsoTime, refreshBackups, refreshSecurity, syncTrackedErrorsNow } from "./api.js";
import { ApiExplorerTab } from "./components/ApiExplorerTab.js";
import { BackupsTab } from "./components/BackupsTab.js";
import { CommandPalette, type PaletteAction } from "./components/CommandPalette.js";
import { ConfirmModal, type ConfirmState } from "./components/ConfirmModal.js";
import { ContainersTab } from "./components/ContainersTab.js";
import { ErrorTrackerTab } from "./components/ErrorTrackerTab.js";
import { LogsTab } from "./components/LogsTab.js";
import { OverviewTab } from "./components/OverviewTab.js";
import { SecurityTab } from "./components/SecurityTab.js";

type TabId = "overview" | "errors" | "backups" | "security" | "containers" | "logs" | "api";
type SseConnectionState = "connected" | "reconnecting" | "disconnected";

const STALE_AFTER_MS = 60_000;

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Activity }> = [
  { id: "overview", label: "Health Matrix", icon: Activity },
  { id: "errors", label: "Error Tracker", icon: Bug },
  { id: "backups", label: "R2 Backups", icon: Cloud },
  { id: "security", label: "Security & CSF", icon: ShieldAlert },
  { id: "containers", label: "Containers & Tools", icon: Box },
  { id: "logs", label: "Live Logs", icon: ScrollText },
  { id: "api", label: "Private APIs", icon: FileCode2 },
];

export function App() {
  const [tab, setTab] = useState<TabId>("overview");
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof localStorage === "undefined") return true;
    const saved = localStorage.getItem("indihub-ops-theme");
    return saved ? saved === "dark" : true;
  });
  const [snapshot, setSnapshot] = useState<PortalSnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sseState, setSseState] = useState<SseConnectionState>("reconnecting");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);
  const [logContainerFilter, setLogContainerFilter] = useState("all");
  const [toast, setToast] = useState<{ msg: string; isError: boolean } | null>(null);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("indihub-ops-theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 5000);
    return () => clearInterval(id);
  }, []);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    setTimeout(() => {
      setToast((curr) => (curr?.msg === msg ? null : curr));
    }, 4500);
  }, []);

  const pullSnapshot = useCallback(async () => {
    try {
      const data = await fetchSnapshot();
      setSnapshot(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Failed to load portal snapshot");
    }
  }, []);

  useEffect(() => {
    void pullSnapshot();
    const es = new EventSource("/api/events");
    let reconnectFailures = 0;

    es.addEventListener("snapshot", (event) => {
      try {
        const parsed = JSON.parse((event as MessageEvent<string>).data) as PortalSnapshot;
        setSnapshot(parsed);
        setLoadError(null);
        setSseState("connected");
        reconnectFailures = 0;
      } catch {
        // ignore parse glitch
      }
    });
    es.onopen = () => {
      reconnectFailures = 0;
      setSseState("connected");
    };
    es.onerror = () => {
      reconnectFailures += 1;
      setSseState(reconnectFailures >= 3 || es.readyState === EventSource.CLOSED ? "disconnected" : "reconnecting");
    };
    return () => {
      es.close();
    };
  }, [pullSnapshot]);

  // Automatic polling fallback whenever SSE is reconnecting or disconnected
  useEffect(() => {
    if (sseState === "connected") return;
    const id = setInterval(() => {
      void pullSnapshot();
    }, 15_000);
    return () => clearInterval(id);
  }, [sseState, pullSnapshot]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function executeConfirm() {
    if (!confirmState || confirmBusy) return;
    setConfirmBusy(true);
    try {
      await confirmState.onConfirm();
      setConfirmState(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Action failed", true);
    } finally {
      setConfirmBusy(false);
    }
  }

  const lastProbeIso = snapshot?.syncStatus.probesLastAt || snapshot?.generatedAt || null;
  const lastProbeMs = lastProbeIso ? Date.parse(lastProbeIso) : NaN;
  const isStale = Boolean(snapshot && (!Number.isFinite(lastProbeMs) || nowMs - lastProbeMs > STALE_AFTER_MS));

  const paletteActions: PaletteAction[] = useMemo(
    () => [
      ...NAV_ITEMS.map((item) => ({
        id: `nav-${item.id}`,
        label: `Open ${item.label}`,
        hint: `Switch main view to ${item.label}`,
        section: "Navigate",
        run: () => setTab(item.id),
      })),
      {
        id: "sync-errors",
        label: "Sync Persistent Error Tracker",
        hint: "Scan API, Worker, Nginx & probe failures into errors.json",
        section: "Errors",
        run: () => {
          void syncTrackedErrorsNow()
            .then((r) => {
              void pullSnapshot();
              showToast(`Error tracker synced (${r.summary.openCount} open).`);
            })
            .catch((e) => showToast(String(e), true));
        },
      },
      {
        id: "sync-r2",
        label: "Sync Cloudflare R2 Snapshots Now",
        hint: "Refresh restic snapshot index and local backups",
        section: "Backups",
        run: () => {
          void refreshBackups()
            .then(() => {
              void pullSnapshot();
              showToast("R2 snapshot index refreshed.");
            })
            .catch((e) => showToast(String(e), true));
        },
      },
      {
        id: "sync-sec",
        label: "Refresh Security & CSF Telemetry",
        hint: "Reload csf.deny, auth.log, ss listening ports & SSL expiry",
        section: "Security",
        run: () => {
          void refreshSecurity()
            .then(() => {
              void pullSnapshot();
              showToast("Security summary refreshed.");
            })
            .catch((e) => showToast(String(e), true));
        },
      },
      {
        id: "toggle-theme",
        label: `Switch to ${dark ? "Light" : "Obsidian Dark"} Theme`,
        hint: "Toggle visual appearance",
        section: "Theme",
        run: () => setDark((d) => !d),
      },
    ],
    [dark, pullSnapshot, showToast],
  );

  const overall = snapshot?.overallStatus ?? "unknown";
  const statusChip =
    overall === "up"
      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
      : overall === "degraded"
        ? "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
        : overall === "down"
          ? "border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400"
          : "border-zinc-500/40 bg-zinc-500/10 text-zinc-500";

  const sseBadgeClass =
    sseState === "connected"
      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
      : sseState === "reconnecting"
        ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
        : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400";

  const sseBadgeLabel =
    sseState === "connected"
      ? "LIVE SSE"
      : sseState === "reconnecting"
        ? "RECONNECTING"
        : "DISCONNECTED (POLL)";

  const auditIntegrity = snapshot?.auditIntegrity;

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 dark:bg-[#09090b] dark:text-zinc-100">
      {/* Sticky Top Operations Bar */}
      <header className="sticky top-0 z-30 border-b border-zinc-200 bg-white/90 backdrop-blur-md dark:border-zinc-800/80 dark:bg-[#09090b]/90">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900">
              <TerminalSquare className="h-4 w-4 text-sky-500" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold tracking-tight">
                  1HandIndia DevOps &amp; Security Console
                </span>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusChip}`}
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-current" />
                  {overall}
                </span>
                {isStale && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                    <AlertTriangle className="h-3 w-3" />
                    STALE DATA
                  </span>
                )}
              </div>
              <div className="font-mono text-[10px] text-zinc-500">
                dev-prod.1handindia.com · Isolated systemd unit (127.0.0.1:3500)
                {snapshot ? ` · evt #${snapshot.eventId}` : ""}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] ${sseBadgeClass}`}
              title={`Stream status: ${sseState}`}
            >
              <Radio className="h-3 w-3" />
              {sseBadgeLabel}
            </span>

            {snapshot?.userEmail && (
              <span className="hidden rounded-md border border-zinc-200 bg-zinc-100 px-2.5 py-1 font-mono text-[11px] text-zinc-700 sm:inline-block dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                {snapshot.userEmail}
              </span>
            )}

            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              aria-label="Open command palette"
            >
              <Command className="h-3.5 w-3.5" />
              <span className="hidden font-mono text-[11px] sm:inline">K</span>
            </button>

            <button
              type="button"
              onClick={() => void pullSnapshot()}
              className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              aria-label="Refresh snapshot"
              title="Force snapshot refresh"
            >
              <RefreshCw className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => setDark((d) => !d)}
              className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-900"
              aria-label="Toggle color theme"
              title="Toggle Dark / Light theme"
            >
              {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {/* Navigation Strip */}
        <div
          className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-4 sm:px-6"
          role="tablist"
          aria-label="Operations Console Sections"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(item.id)}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-3 py-2 text-xs font-medium transition-colors ${
                  active
                    ? "border-sky-500 text-sky-600 dark:text-sky-400"
                    : "border-transparent text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
                {item.id === "errors" && (snapshot?.errorsSummary.openCount ?? 0) > 0 && (
                  <span className="rounded-full bg-rose-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                    {snapshot?.errorsSummary.openCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
        {loadError && (
          <div
            role="alert"
            className="mb-4 flex items-center justify-between gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 font-mono text-xs text-rose-600 dark:text-rose-400"
          >
            <span>API sync error: {loadError}</span>
            <button
              type="button"
              onClick={() => void pullSnapshot()}
              className="rounded border border-rose-500/40 px-2 py-0.5 text-[11px] hover:bg-rose-500/20"
            >
              Retry
            </button>
          </div>
        )}

        {isStale && snapshot && (
          <div className="mb-4 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 font-mono text-xs text-amber-700 dark:text-amber-300">
            Telemetry appears stale (last probe sync: {formatIsoTime(lastProbeIso)}). Polling fallback
            is active; verify `indihub-ops.service` if timestamps do not advance.
          </div>
        )}

        {!snapshot ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-28 animate-pulse rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]"
                />
              ))}
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-10 text-center font-mono text-xs text-zinc-500 dark:border-zinc-800 dark:bg-[#111114]">
              Connecting to 1HandIndia Ops Control Plane...
            </div>
          </div>
        ) : (
          <>
            {tab === "overview" && (
              <OverviewTab
                snapshot={snapshot}
                isStale={isStale}
                onOpenErrors={() => setTab("errors")}
              />
            )}
            {tab === "errors" && (
              <ErrorTrackerTab
                summary={snapshot.errorsSummary}
                recentErrors={snapshot.recentErrors}
                onConfirm={setConfirmState}
                onToast={showToast}
                onRefreshState={() => void pullSnapshot()}
              />
            )}
            {tab === "backups" && (
              <BackupsTab
                backups={snapshot.backups}
                onConfirm={setConfirmState}
                onToast={showToast}
                onRefreshState={() => void pullSnapshot()}
              />
            )}
            {tab === "security" && (
              <SecurityTab
                security={snapshot.security}
                onConfirm={setConfirmState}
                onToast={showToast}
                onRefreshState={() => void pullSnapshot()}
              />
            )}
            {tab === "containers" && (
              <ContainersTab
                containers={snapshot.containers}
                probes={snapshot.probes}
                onConfirm={setConfirmState}
                onToast={showToast}
                onRefreshState={() => void pullSnapshot()}
                onInspectLogs={(name) => {
                  setLogContainerFilter(name);
                  setTab("logs");
                }}
              />
            )}
            {tab === "logs" && (
              <LogsTab
                containers={snapshot.containers}
                initialContainer={logContainerFilter}
              />
            )}
            {tab === "api" && <ApiExplorerTab onToast={showToast} />}
          </>
        )}

        {/* Collapsible Persistent Audit Trail */}
        {snapshot && (
          <section className="mt-8 rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]">
            <button
              type="button"
              onClick={() => setAuditOpen((o) => !o)}
              aria-expanded={auditOpen}
              className="flex w-full items-center justify-between px-4 py-3 text-left"
            >
              <div className="flex flex-wrap items-center gap-2">
                <History className="h-4 w-4 text-zinc-400" />
                <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Operator Audit Trail ({snapshot.auditLog.length} recent events)
                </span>
                {auditIntegrity && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                      auditIntegrity.status === "ok"
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : auditIntegrity.status === "degraded"
                          ? "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                    }`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    {auditIntegrity.status === "ok"
                      ? `CHAIN VERIFIED (${auditIntegrity.verifiedChainRecords})`
                      : auditIntegrity.status === "degraded"
                        ? `CORRUPTED LINES: ${auditIntegrity.corruptedLines}`
                        : "AUDIT CHAIN WARNING"}
                  </span>
                )}
              </div>
              {auditOpen ? (
                <ChevronUp className="h-4 w-4 text-zinc-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-zinc-400" />
              )}
            </button>

            {auditOpen && (
              <div className="max-h-64 divide-y divide-zinc-200 overflow-y-auto border-t border-zinc-200 dark:divide-zinc-800/80 dark:border-zinc-800/80">
                {snapshot.auditLog.length === 0 ? (
                  <div className="p-4 text-center text-xs text-zinc-500">
                    No operator mutations logged yet.
                  </div>
                ) : (
                  snapshot.auditLog.map((entry, i) => (
                    <div
                      key={`${entry.timestamp}-${entry.seq ?? i}`}
                      className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 font-mono text-[11px]"
                    >
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            entry.ok ? "bg-emerald-500" : "bg-rose-500"
                          }`}
                        />
                        {entry.seq !== undefined && (
                          <span className="text-zinc-400">#{entry.seq}</span>
                        )}
                        <span className="text-zinc-500">{formatIsoTime(entry.timestamp)}</span>
                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                          {entry.actor}
                        </span>
                        <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] dark:bg-zinc-800">
                          {entry.action}
                        </span>
                        <span className="text-sky-600 dark:text-sky-400">{entry.target}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="truncate text-zinc-500">{entry.detail}</span>
                        {entry.hash && (
                          <span className="text-[10px] text-zinc-400" title={`sha256: ${entry.hash}`}>
                            {entry.hash.slice(0, 8)}
                          </span>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed right-5 bottom-5 z-50 max-w-sm rounded-lg border px-4 py-2.5 text-xs font-medium shadow-xl ${
            toast.isError
              ? "border-rose-500/40 bg-rose-950 text-rose-100"
              : "border-zinc-700 bg-zinc-900 text-zinc-100"
          }`}
        >
          {toast.msg}
        </div>
      )}

      <ConfirmModal
        state={confirmState}
        busy={confirmBusy}
        onClose={() => !confirmBusy && setConfirmState(null)}
        onExecute={() => void executeConfirm()}
      />

      <CommandPalette
        open={paletteOpen}
        actions={paletteActions}
        onClose={() => setPaletteOpen(false)}
      />
    </div>
  );
}
