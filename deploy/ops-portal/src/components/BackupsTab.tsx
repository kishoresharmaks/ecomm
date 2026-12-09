import {
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  FolderTree,
  HardDriveDownload,
  Lock,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { useState } from "react";
import type { BackupState } from "../../shared/types.js";
import {
  fetchSnapshotFiles,
  formatBytes,
  formatIsoTime,
  formatUnixTs,
  refreshBackups,
  runBackupNow,
  runRestoreTestNow,
} from "../api.js";
import type { ConfirmState } from "./ConfirmModal.js";

const RESTORE_RUNBOOK_SNIPPETS = [
  {
    title: "Create mandatory checkpoint backup before production restore",
    cmd: "sudo /usr/local/sbin/indihub-backup",
  },
  {
    title: "Pull latest PostgreSQL dumps from R2 to /tmp/r2-restore",
    cmd: "sudo bash -c 'set -a; source /etc/indihub/backup.env; set +a; mkdir -p /tmp/r2-restore && restic restore latest --target /tmp/r2-restore --include \"/var/backups/indihub/daily/*/postgres/*.dump\"'",
  },
  {
    title: "Run automated monthly pg_restore verification drill",
    cmd: "sudo /usr/local/sbin/indihub-restore-test",
  },
  {
    title: "List all Cloudflare R2 snapshots manually",
    cmd: "sudo bash -c 'set -a; source /etc/indihub/backup.env; set +a; restic snapshots'",
  },
];

export function BackupsTab({
  backups,
  onConfirm,
  onToast,
  onRefreshState,
}: {
  backups: BackupState;
  onConfirm: (cfg: ConfirmState) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onRefreshState: () => void;
}) {
  const [selectedSnapId, setSelectedSnapId] = useState<string | null>(null);
  const [snapFiles, setSnapFiles] = useState<
    Array<{ path: string; type: string; size: number; mtime: string }>
  >([]);
  const [snapTruncated, setSnapTruncated] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [logMode, setLogMode] = useState<"backup" | "restore">("backup");

  async function handleSyncR2() {
    if (syncing) return;
    setSyncing(true);
    try {
      await refreshBackups();
      onRefreshState();
      onToast("R2 snapshots & local backup manifests synced.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to refresh backups", true);
    } finally {
      setSyncing(false);
    }
  }

  async function handleInspectSnapshot(id: string) {
    setSelectedSnapId(id);
    setLoadingFiles(true);
    try {
      const res = await fetchSnapshotFiles(id);
      setSnapFiles(res.entries);
      setSnapTruncated(res.truncated);
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to inspect R2 snapshot", true);
      setSnapFiles([]);
    } finally {
      setLoadingFiles(false);
    }
  }

  function promptRunBackup() {
    onConfirm({
      title: "Run R2 Encrypted Backup Now?",
      actionLabel: "Start Systemd Backup Unit",
      target: "indihub-backup.service -> indihub-vps-backups",
      description:
        "Starts indihub-backup.service: dumps PostgreSQL (indihub + indihub_staging), snapshots Grafana SQLite & Portainer/configs, encrypts via AES-256 restic, and pushes to Cloudflare R2 bucket indihub-vps-backups.",
      confirmLabel: "Start Backup Job",
      tone: "primary",
      onConfirm: async () => {
        const res = await runBackupNow();
        onRefreshState();
        onToast(
          res.alreadyRunning
            ? "Backup service is already running."
            : "Started indihub-backup.service in background.",
        );
      },
    });
  }

  function promptRestoreDrill() {
    onConfirm({
      title: "Run Non-Destructive pg_restore Verification Drill?",
      actionLabel: "Start Scratch Restore Verification",
      target: "indihub-restore-test.service (scratch DBs only)",
      description:
        "Starts indihub-restore-test.service: restores latest dumps into disposable scratch databases (indihub_restore_test & indihub_staging_restore_test), verifies table/user counts, and drops the scratch DBs without touching live production tables.",
      confirmLabel: "Start Restore Drill",
      tone: "warning",
      onConfirm: async () => {
        const res = await runRestoreTestNow();
        onRefreshState();
        onToast(
          res.alreadyRunning
            ? "Restore verification drill is already running."
            : "Started indihub-restore-test.service in background.",
        );
      },
    });
  }

  function copySnippet(text: string) {
    void navigator.clipboard.writeText(text);
    onToast("Command copied to clipboard.");
  }

  const m = backups.metrics;
  const jobBusy = Boolean(backups.activeJob);

  return (
    <div className="space-y-6">
      {/* Backup KPIs + Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <Cloud className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Cloudflare R2 Repository (indihub-vps-backups)
              </h2>
              {backups.activeJob && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-medium text-amber-600 dark:text-amber-400">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  running {backups.activeJob.type}
                </span>
              )}
            </div>
            <p className="font-mono text-[11px] text-zinc-500">
              Last R2 index sync: {formatIsoTime(backups.r2LastSyncedAt)} · Daily 02:15 IST &amp;
              Monthly 1st 03:15 IST
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSyncR2()}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            {syncing ? "Syncing..." : "Sync R2 Index"}
          </button>
          <button
            type="button"
            disabled={jobBusy}
            onClick={promptRestoreDrill}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-50 dark:text-amber-300"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Run pg_restore Drill
          </button>
          <button
            type="button"
            disabled={jobBusy}
            onClick={promptRunBackup}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            Run R2 Backup Now
          </button>
        </div>
      </div>

      {/* Explicit Production Restore Safety Policy Banner */}
      <div className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-100/80 px-4 py-2.5 text-xs text-zinc-700 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-300">
        <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
        <span>
          <strong>Production Restore Guard:</strong> Automatic production restoration is intentionally
          disabled. Overwriting production databases requires explicit human sign-off, a pre-restore
          checkpoint (`sudo /usr/local/sbin/indihub-backup`), and SSH execution per the Disaster
          Recovery Runbook.
        </span>
      </div>

      {backups.r2SyncError && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 font-mono text-xs text-amber-700 dark:text-amber-300">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          R2 sync notice: {backups.r2SyncError}
        </div>
      )}

      {/* Metrics Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="text-xs text-zinc-500">Last Backup Result</div>
          <div className="mt-1.5 flex items-center gap-2">
            <span
              className={`font-mono text-lg font-semibold ${
                m.lastStatus === 1
                  ? "text-emerald-600 dark:text-emerald-400"
                  : m.lastStatus === 0
                    ? "text-rose-500"
                    : "text-zinc-400"
              }`}
            >
              {m.lastStatus === 1 ? "SUCCESS" : m.lastStatus === 0 ? "FAILED" : "PENDING"}
            </span>
            {m.durationSec !== null && (
              <span className="font-mono text-xs text-zinc-500">({m.durationSec}s)</span>
            )}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {formatUnixTs(m.lastSuccessTs)}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="text-xs text-zinc-500">Retained R2 Snapshots</div>
          <div className="mt-1.5 flex items-baseline gap-2 font-mono">
            <span className="text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
              {backups.r2Snapshots.length || m.r2SnapshotCount}
            </span>
            <span className="text-xs text-zinc-500">
              {backups.r2RestoreSizeBytes
                ? `restore size ${formatBytes(backups.r2RestoreSizeBytes)}`
                : "policy: 7d / 4w / 6m"}
            </span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            R2 keys: {m.r2Configured ? "Active (AES-256 separate host env)" : "Not configured"}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="text-xs text-zinc-500">Local Hot Staging Size</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
            {formatBytes(m.localBytes)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            {backups.localBackups.length} local folder(s) in /var/backups/indihub/daily
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>pg_restore Drill Proof</span>
            <Database className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-1.5 flex items-center gap-2 font-mono">
            <span
              className={`text-lg font-semibold ${
                m.restoreTestLastStatus === 1
                  ? "text-emerald-600 dark:text-emerald-400"
                  : m.restoreTestLastStatus === 0
                    ? "text-rose-500"
                    : "text-zinc-400"
              }`}
            >
              {m.restoreTestLastStatus === 1 ? "VERIFIED" : m.restoreTestLastStatus === 0 ? "FAILED" : "--"}
            </span>
          </div>
          <div className="mt-1 font-mono text-[11px] text-zinc-500">
            prod {m.restoreTestTablesProd ?? "--"} tbl / {m.restoreTestUsersProd ?? "--"} usr · stg{" "}
            {m.restoreTestTablesStaging ?? "--"} tbl
          </div>
        </div>
      </div>

      {/* R2 Snapshots & File Tree Explorer */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-6 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <HardDriveDownload className="h-4 w-4 text-sky-500" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                R2 Encrypted Snapshots ({backups.r2Snapshots.length})
              </h3>
            </div>
            <span className="text-[11px] text-zinc-500">Click row to browse paths</span>
          </div>

          <div className="max-h-80 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800/80">
            {backups.r2Snapshots.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                No R2 snapshots loaded yet. Click Sync R2 Index or check /etc/indihub/backup.env.
              </div>
            ) : (
              backups.r2Snapshots.map((snap) => {
                const active = selectedSnapId === snap.shortId;
                return (
                  <button
                    key={snap.id}
                    type="button"
                    onClick={() => void handleInspectSnapshot(snap.shortId)}
                    className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left transition-colors ${
                      active
                        ? "bg-sky-500/10"
                        : "hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-sky-600 dark:text-sky-400">
                          {snap.shortId}
                        </span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {formatIsoTime(snap.time)}
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {snap.tags.map((t) => (
                          <span
                            key={t}
                            className="rounded border border-zinc-200 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"
                          >
                            {t}
                          </span>
                        ))}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-zinc-500">
                      {snap.paths.length} paths
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-6 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <FolderTree className="h-4 w-4 text-emerald-500" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                {selectedSnapId
                  ? `Snapshot ${selectedSnapId} Contents (Paths Only)`
                  : "Snapshot Path Inspector"}
              </h3>
            </div>
            {snapTruncated && (
              <span className="font-mono text-[10px] text-amber-500">Showing first 500</span>
            )}
          </div>

          <div className="max-h-80 overflow-y-auto p-3 font-mono text-[11px]">
            {loadingFiles ? (
              <div className="p-6 text-center text-zinc-500">Querying encrypted R2 tree...</div>
            ) : !selectedSnapId ? (
              <div className="p-6 text-center font-sans text-xs text-zinc-500">
                Select any R2 snapshot on the left to verify backed-up paths without decrypting
                file contents or secrets.
              </div>
            ) : snapFiles.length === 0 ? (
              <div className="p-6 text-center text-zinc-500">No entries returned.</div>
            ) : (
              <div className="space-y-1">
                {snapFiles.map((f) => (
                  <div
                    key={f.path}
                    className="flex items-center justify-between gap-2 rounded px-2 py-1 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                  >
                    <span className="truncate text-zinc-800 dark:text-zinc-200">{f.path}</span>
                    <span className="shrink-0 text-zinc-500">
                      {f.type === "dir" ? "dir" : formatBytes(f.size)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Systemd Logs + Local Backups + Restore Reference */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-7 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-zinc-400" />
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Systemd Backup &amp; Restore Logs
              </h3>
            </div>
            <div className="flex gap-1 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-900">
              <button
                type="button"
                onClick={() => setLogMode("backup")}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  logMode === "backup"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-500"
                }`}
              >
                indihub-backup
              </button>
              <button
                type="button"
                onClick={() => setLogMode("restore")}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium ${
                  logMode === "restore"
                    ? "bg-white text-zinc-900 shadow-xs dark:bg-zinc-800 dark:text-zinc-100"
                    : "text-zinc-500"
                }`}
              >
                restore-test
              </button>
            </div>
          </div>
          <pre className="max-h-72 overflow-auto bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-200">
            {(logMode === "backup" ? backups.backupLogTail : backups.restoreLogTail).join("\n") ||
              "No recent journal entries loaded."}
          </pre>
        </section>

        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              Local Daily Staging (/var/backups/indihub/daily)
            </h3>
            <div className="mt-3 space-y-2">
              {backups.localBackups.length === 0 ? (
                <div className="text-xs text-zinc-500">No local directories listed.</div>
              ) : (
                backups.localBackups.map((lb) => (
                  <div
                    key={lb.stamp}
                    className="rounded-lg border border-zinc-200/80 bg-zinc-50 p-2.5 dark:border-zinc-800 dark:bg-zinc-900/40"
                  >
                    <div className="flex items-center justify-between gap-2 font-mono text-xs">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {lb.stamp}
                      </span>
                      <div className="flex items-center gap-2">
                        {lb.checksumValid === true && (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-600 dark:text-emerald-400">
                            SHA256 OK
                          </span>
                        )}
                        {lb.checksumValid === false && (
                          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] text-rose-500">
                            CHECKSUM FAIL
                          </span>
                        )}
                        <span className="text-zinc-500">{formatBytes(lb.sizeBytes)}</span>
                      </div>
                    </div>
                    <div className="mt-1 truncate font-mono text-[10px] text-zinc-500">
                      {lb.files.slice(0, 6).join(", ")}
                      {lb.files.length > 6 ? ` +${lb.files.length - 6} more` : ""}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Quick Disaster Recovery Runbook
            </h3>
            <div className="mt-2.5 space-y-2">
              {RESTORE_RUNBOOK_SNIPPETS.map((snip) => (
                <div
                  key={snip.title}
                  className="rounded-lg border border-zinc-200/80 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/40"
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                    <span>{snip.title}</span>
                    <button
                      type="button"
                      onClick={() => copySnippet(snip.cmd)}
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-200 hover:text-zinc-800 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      aria-label={`Copy command: ${snip.title}`}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <code className="mt-1 block overflow-x-auto font-mono text-[10px] text-sky-700 dark:text-sky-400">
                    {snip.cmd}
                  </code>
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
