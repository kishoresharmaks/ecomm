import {
  Activity,
  AlertCircle,
  ArrowRight,
  Bug,
  CheckCircle2,
  Cpu,
  HardDrive,
  MemoryStick,
  Server,
  ShieldCheck,
  Timer,
} from "lucide-react";
import type { HealthStatus, PortalSnapshot, ProbeItem } from "../../shared/types.js";
import { formatBytes, formatDuration, formatIsoTime } from "../api.js";

function StatusBadge({ status }: { status: HealthStatus | string }) {
  const norm = status.toLowerCase();
  if (norm === "up" || norm === "active" || norm === "running" || norm === "healthy" || norm === "inactive" || norm === "ok") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        {status}
      </span>
    );
  }
  if (norm === "degraded" || norm === "pending" || norm === "activating" || norm === "starting") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-amber-600 dark:text-amber-400">
        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
        {status}
      </span>
    );
  }
  if (norm === "down" || norm === "firing" || norm === "failed" || norm === "unhealthy") {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-rose-600 dark:text-rose-400">
        <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
        {status}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-400/30 bg-zinc-500/10 px-2 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:text-zinc-400">
      <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" />
      {status}
    </span>
  );
}

function MeterBar({ percent }: { percent: number }) {
  const clamped = Math.min(100, Math.max(0, percent));
  const color =
    clamped >= 90 ? "bg-rose-500" : clamped >= 75 ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
      <div className={`h-full transition-all duration-300 ${color}`} style={{ width: `${clamped}%` }} />
    </div>
  );
}

const CATEGORY_LABELS: Record<ProbeItem["category"], string> = {
  public: "Public Edge (HTTPS)",
  internal: "Internal Gateway",
  datastore: "Core Datastores",
  ops: "Observability & Admin",
};

export function OverviewTab({
  snapshot,
  isStale = false,
  onOpenErrors,
}: {
  snapshot: PortalSnapshot;
  isStale?: boolean;
  onOpenErrors?: () => void;
}) {
  const host = snapshot.host;
  const categories: ProbeItem["category"][] = ["public", "internal", "datastore", "ops"];
  const firingAlerts = snapshot.alerts.items.filter((a) => a.state === "firing");
  const errSummary = snapshot.errorsSummary;
  const activeIssues = (snapshot.recentErrors ?? []).filter(
    (e) => e.status === "open" || e.status === "acknowledged",
  );

  return (
    <div className="space-y-6">
      {/* Host Telemetry Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Host CPU Load</span>
            <Cpu className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 font-mono">
            <span className="text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
              {host ? host.load1m.toFixed(2) : "--"}
            </span>
            <span className="text-xs text-zinc-500">
              / {host ? `${host.cpuCores} vCPU` : "--"}
            </span>
          </div>
          <div className="mt-2 font-mono text-[11px] text-zinc-500">
            5m: {host ? host.load5m.toFixed(2) : "--"} · 15m: {host ? host.load15m.toFixed(2) : "--"}
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Memory Usage</span>
            <MemoryStick className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 font-mono">
            <span className="text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
              {host ? `${host.memUsedPercent}%` : "--"}
            </span>
            <span className="text-xs text-zinc-500">
              avail {host ? formatBytes(host.memAvailableBytes) : "--"} /{" "}
              {host ? formatBytes(host.memTotalBytes) : "--"}
            </span>
          </div>
          <MeterBar percent={host?.memUsedPercent ?? 0} />
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Root Filesystem (/)</span>
            <HardDrive className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-baseline gap-2 font-mono">
            <span className="text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
              {host ? `${host.diskUsedPercent}%` : "--"}
            </span>
            <span className="text-xs text-zinc-500">
              free {host ? formatBytes(host.diskFreeBytes) : "--"} /{" "}
              {host ? formatBytes(host.diskTotalBytes) : "--"}
            </span>
          </div>
          <MeterBar percent={host?.diskUsedPercent ?? 0} />
        </div>

        <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between text-xs text-zinc-500">
            <span>Node Uptime &amp; Slot</span>
            <Server className="h-4 w-4 text-zinc-400" />
          </div>
          <div className="mt-2 flex items-center justify-between">
            <span className="font-mono text-2xl font-semibold tabular-nums text-zinc-900 dark:text-zinc-50">
              {host ? formatDuration(host.uptimeSeconds) : "--"}
            </span>
            <span className="rounded-md border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] font-medium uppercase text-sky-600 dark:text-sky-400">
              slot:{snapshot.activeSlot}
            </span>
          </div>
          <div className="mt-2 truncate font-mono text-[11px] text-zinc-500">
            host: {host?.hostname ?? "--"}
          </div>
        </div>
      </div>

      {/* Persistent Error Tracker Quick Summary */}
      <section className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
          <div className="flex flex-wrap items-center gap-2.5">
            <Bug
              className={`h-4 w-4 ${
                errSummary.openCount > 0 ? "text-rose-500" : "text-emerald-500"
              }`}
            />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Persistent Error Store
            </h2>
            <span
              className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                errSummary.openCount > 0
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
              }`}
            >
              {errSummary.openCount} OPEN
            </span>
            {errSummary.acknowledgedCount > 0 && (
              <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                {errSummary.acknowledgedCount} ACK
              </span>
            )}
            <span className="font-mono text-[11px] text-zinc-500">
              {errSummary.last24hOccurrences} occurrences (24h) · {errSummary.totalTracked} stored
            </span>
          </div>

          <div className="flex items-center gap-3">
            <span className="font-mono text-[11px] text-zinc-500">
              Synced: {formatIsoTime(errSummary.lastIngestedAt)} ({errSummary.sourceMode})
            </span>
            {onOpenErrors && (
              <button
                type="button"
                onClick={onOpenErrors}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-medium text-sky-600 hover:bg-sky-500/20 dark:text-sky-400"
              >
                Open Error Tracker
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {activeIssues.length === 0 ? (
          <div className="px-4 py-3 text-xs text-zinc-500">
            Zero open application, Nginx 5xx, or infrastructure errors in persistent store.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
            {activeIssues.slice(0, 4).map((issue) => (
              <div
                key={issue.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        issue.severity === "critical"
                          ? "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-400"
                          : "border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400"
                      }`}
                    >
                      {issue.severity}
                    </span>
                    <span className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                      {issue.title}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                    {issue.service} · last seen {formatIsoTime(issue.lastSeenAt)} · {issue.message}
                  </div>
                </div>
                <span className="shrink-0 rounded bg-zinc-100 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                  {issue.occurrenceCount}x
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Endpoint Probes */}
      <section className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Live Infrastructure Probes (15s Interval)
            </h2>
          </div>
          <span
            className={`font-mono text-[11px] ${
              isStale ? "font-semibold text-amber-500" : "text-zinc-500"
            }`}
          >
            Last probed: {formatIsoTime(snapshot.syncStatus.probesLastAt)}
            {isStale ? " (stale)" : ""}
          </span>
        </div>

        <div className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
          {snapshot.probes.length === 0 ? (
            <div className="p-6 text-center text-xs text-zinc-500">
              Probe results pending initial cycle...
            </div>
          ) : (
            categories.map((cat) => {
              const list = snapshot.probes.filter((p) => p.category === cat);
              if (list.length === 0) return null;
              return (
                <div key={cat} className="p-4">
                  <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                    {CATEGORY_LABELS[cat]}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {list.map((probe) => (
                      <div
                        key={probe.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/40"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-medium text-zinc-900 dark:text-zinc-100">
                              {probe.label}
                            </span>
                            {probe.sslDaysRemaining !== null && (
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${
                                  probe.sslDaysRemaining < 14
                                    ? "border-rose-500/40 text-rose-500"
                                    : "border-zinc-300 text-zinc-600 dark:border-zinc-700 dark:text-zinc-400"
                                }`}
                              >
                                SSL {probe.sslDaysRemaining}d
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 truncate font-mono text-[11px] text-zinc-500">
                            {probe.detail}
                          </div>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1">
                          <StatusBadge status={probe.status} />
                          <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                            {probe.latencyMs}ms
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Prometheus Alerts & Systemd Timers */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              {snapshot.alerts.sourceStatus === "unavailable" || firingAlerts.length > 0 ? (
                <AlertCircle className="h-4 w-4 text-amber-500" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              )}
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Prometheus Alert Rules ({snapshot.alerts.items.length})
              </h2>
            </div>
            <span className="font-mono text-[11px] text-zinc-500">
              {snapshot.alerts.sourceStatus === "unavailable"
                ? "unavailable"
                : `${firingAlerts.length} firing`}
            </span>
          </div>

          {snapshot.alerts.sourceStatus === "unavailable" ? (
            <div className="p-4 text-xs text-amber-600 dark:text-amber-400">
              Prometheus unreachable ({snapshot.alerts.error}). Direct host, R2 backup, and security
              monitors remain fully operational.
            </div>
          ) : snapshot.alerts.items.length === 0 ? (
            <div className="p-4 text-xs text-zinc-500">No alerting rules loaded yet.</div>
          ) : (
            <div className="max-h-72 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800/80">
              {snapshot.alerts.items.map((rule) => (
                <div key={rule.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {rule.name}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500">
                      {rule.summary || `severity: ${rule.severity}`}
                    </div>
                  </div>
                  <StatusBadge status={rule.state === "inactive" ? "ok" : rule.state} />
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-sky-500" />
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Systemd Services &amp; Timers
              </h2>
            </div>
            <ShieldCheck className="h-4 w-4 text-zinc-400" />
          </div>

          {snapshot.systemdUnits.length === 0 ? (
            <div className="p-4 text-xs text-zinc-500">No systemd unit telemetry reported yet.</div>
          ) : (
            <div className="max-h-72 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800/80">
              {snapshot.systemdUnits.map((unit) => (
                <div key={unit.name} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {unit.name}
                    </div>
                    <div className="truncate font-mono text-[11px] text-zinc-500">
                      {unit.nextElapse
                        ? `Next: ${unit.nextElapse}`
                        : unit.lastTrigger
                          ? `Last: ${unit.lastTrigger}`
                          : `SubState: ${unit.subState}`}
                    </div>
                  </div>
                  <StatusBadge status={unit.activeState} />
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
