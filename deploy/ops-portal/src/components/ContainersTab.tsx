import {
  Activity,
  Box,
  ExternalLink,
  RotateCw,
  ScrollText,
  ServerCog,
} from "lucide-react";
import { useState } from "react";
import type { ContainerItem, ProbeItem } from "../../shared/types.js";
import { restartContainer } from "../api.js";
import type { ConfirmState } from "./ConfirmModal.js";

const DEV_TOOLS = [
  {
    name: "Grafana Observability",
    href: "https://grafana.1handindia.com",
    probeId: "grafana",
    description: "Dashboards, Loki live logs, PostgreSQL queries & 15 Unified Alerts",
  },
  {
    name: "Prometheus Metrics",
    href: "https://prometheus.1handindia.com",
    probeId: "prometheus",
    description: "10 scrape targets, blackbox HTTP/TLS probes & alert evaluation rules",
  },
  {
    name: "Portainer CE",
    href: "https://portainer.1handindia.com",
    probeId: "portainer",
    description: "Docker Compose stacks, volumes, images & container inspect",
  },
  {
    name: "1HandIndia Storefront",
    href: "https://1handindia.com",
    probeId: "web-public",
    description: "Live customer web portal via Cloudflare + Nginx edge",
  },
  {
    name: "1HandIndia Public API",
    href: "https://api.1handindia.com/api/health/ready",
    probeId: "api-public",
    description: "NestJS API readiness & database/Redis dependency health",
  },
];

export function ContainersTab({
  containers,
  probes,
  onConfirm,
  onToast,
  onRefreshState,
  onInspectLogs,
}: {
  containers: ContainerItem[];
  probes: ProbeItem[];
  onConfirm: (cfg: ConfirmState) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onRefreshState: () => void;
  onInspectLogs: (containerName: string) => void;
}) {
  const [restartingName, setRestartingName] = useState<string | null>(null);

  function promptRestart(c: ContainerItem) {
    onConfirm({
      title: `Restart Container ${c.name}?`,
      actionLabel: "Docker Graceful Restart (10s stop timeout)",
      target: `${c.name} (${c.image})`,
      description: `Sends a graceful 10s SIGTERM/SIGKILL restart to "${c.name}" via the local Docker socket. Only allowlisted 1HandIndia app/monitoring containers and Portainer can be restarted.`,
      confirmLabel: `Restart ${c.name}`,
      tone: "warning",
      onConfirm: async () => {
        setRestartingName(c.name);
        try {
          await restartContainer(c.name);
          onRefreshState();
          onToast(`Restarted container ${c.name}.`);
        } finally {
          setRestartingName(null);
        }
      },
    });
  }

  return (
    <div className="space-y-6">
      {/* Quick Zero-Trust Tool Launchers */}
      <section className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ServerCog className="h-4 w-4 text-sky-500" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Private DevOps Tools &amp; Zero-Trust Entrypoints
            </h2>
          </div>
          <span className="font-mono text-[11px] text-zinc-500">
            Protected by Cloudflare Access (team: proud-band-92d7)
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {DEV_TOOLS.map((tool) => {
            const probe = probes.find((p) => p.id === tool.probeId);
            const up = probe?.status === "up";
            return (
              <a
                key={tool.href}
                href={tool.href}
                target="_blank"
                rel="noreferrer"
                className="group flex flex-col justify-between rounded-lg border border-zinc-200 bg-zinc-50/80 p-3.5 transition-colors hover:border-sky-500/50 dark:border-zinc-800 dark:bg-zinc-900/40 dark:hover:border-sky-500/50"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-900 group-hover:text-sky-600 dark:text-zinc-100 dark:group-hover:text-sky-400">
                      {tool.name}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          up
                            ? "bg-emerald-500"
                            : probe?.status === "down"
                              ? "bg-rose-500"
                              : "bg-zinc-400"
                        }`}
                      />
                      <ExternalLink className="h-3.5 w-3.5 text-zinc-400 group-hover:text-sky-500" />
                    </div>
                  </div>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                    {tool.description}
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between font-mono text-[10px] text-zinc-500">
                  <span className="truncate">{tool.href.replace("https://", "")}</span>
                  <span>{probe ? `${probe.latencyMs}ms` : "--"}</span>
                </div>
              </a>
            );
          })}
        </div>
      </section>

      {/* Container Inventory Table */}
      <section className="overflow-hidden rounded-xl border border-zinc-200 bg-white dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
          <div className="flex items-center gap-2">
            <Box className="h-4 w-4 text-emerald-500" />
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Docker Containers ({containers.length})
            </h2>
          </div>
          <span className="flex items-center gap-1.5 font-mono text-[11px] text-zinc-500">
            <Activity className="h-3.5 w-3.5" />
            /var/run/docker.sock
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 font-mono text-[11px] text-zinc-500 dark:bg-zinc-900/70">
              <tr>
                <th className="px-4 py-2.5">Container</th>
                <th className="px-4 py-2.5">Project</th>
                <th className="px-4 py-2.5">State / Health</th>
                <th className="px-4 py-2.5">Image</th>
                <th className="px-4 py-2.5">Uptime Status</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800/80">
              {containers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-zinc-500">
                    No containers reported from Docker socket (or Docker daemon is currently unreachable).
                  </td>
                </tr>
              ) : (
                containers.map((c) => {
                  const isRunning = c.state === "running";
                  const isUnhealthy = c.health === "unhealthy";
                  const busy = restartingName === c.name;
                  return (
                    <tr key={c.id} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40">
                      <td className="px-4 py-2.5 font-mono font-medium text-zinc-900 dark:text-zinc-100">
                        {c.name}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                        {c.project || "--"}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${
                            isUnhealthy
                              ? "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                              : isRunning
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isUnhealthy
                                ? "bg-rose-500"
                                : isRunning
                                  ? "bg-emerald-500"
                                  : "bg-amber-500"
                            }`}
                          />
                          {c.state}
                          {c.health !== "none" && c.health !== c.state ? ` (${c.health})` : ""}
                        </span>
                      </td>
                      <td className="max-w-[220px] truncate px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                        {c.image}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-500">
                        {c.statusText}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!c.restartAllowed}
                            onClick={() => onInspectLogs(c.name)}
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                          >
                            <ScrollText className="h-3 w-3" />
                            Logs
                          </button>
                          <button
                            type="button"
                            disabled={!c.restartAllowed || busy}
                            onClick={() => promptRestart(c)}
                            className="inline-flex items-center gap-1 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-700 hover:bg-amber-500/20 disabled:opacity-40 dark:text-amber-300"
                          >
                            <RotateCw className={`h-3 w-3 ${busy ? "animate-spin" : ""}`} />
                            {busy ? "Restarting..." : "Restart"}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
