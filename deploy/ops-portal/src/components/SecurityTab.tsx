import {
  Ban,
  Globe,
  Lock,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  ShieldBan,
  Unlock,
} from "lucide-react";
import { useState } from "react";
import type { SecurityState } from "../../shared/types.js";
import { blockIpInCsf, formatIsoTime, refreshSecurity, unblockIpInCsf } from "../api.js";
import type { ConfirmState } from "./ConfirmModal.js";

export function SecurityTab({
  security,
  onConfirm,
  onToast,
  onRefreshState,
}: {
  security: SecurityState;
  onConfirm: (cfg: ConfirmState) => void;
  onToast: (msg: string, isError?: boolean) => void;
  onRefreshState: () => void;
}) {
  const [ipInput, setIpInput] = useState("");
  const [commentInput, setCommentInput] = useState("Blocked via DevOps Security Console");
  const [denyFilter, setDenyFilter] = useState("");
  const [syncing, setSyncing] = useState(false);

  async function handleRefresh() {
    if (syncing) return;
    setSyncing(true);
    try {
      await refreshSecurity();
      onRefreshState();
      onToast("Security telemetry refreshed.");
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Failed to refresh security telemetry", true);
    } finally {
      setSyncing(false);
    }
  }

  function promptBlockIp(targetIp: string, reason: string) {
    const clean = targetIp.trim();
    if (!clean) return;
    onConfirm({
      title: `Block IP ${clean} in CSF Firewall?`,
      actionLabel: "csf -d (Permanent Deny Rule)",
      target: clean,
      description: `Executes 'csf -d ${clean}' on indihub-vps with comment "${reason}". Private, loopback, CGNAT, and reserved IP ranges are rejected on both frontend and root wrapper.`,
      confirmLabel: `Block ${clean}`,
      tone: "danger",
      onConfirm: async () => {
        await blockIpInCsf(clean, reason);
        setIpInput("");
        onRefreshState();
        onToast(`Blocked ${clean} in CSF firewall.`);
      },
    });
  }

  function promptUnblockIp(targetIp: string) {
    onConfirm({
      title: `Unblock ${targetIp} from CSF Deny List?`,
      actionLabel: "csf -dr (Remove Firewall Deny)",
      target: targetIp,
      description: `Executes 'csf -dr ${targetIp}' to remove this entry from /etc/csf/csf.deny.`,
      confirmLabel: "Remove Block",
      tone: "warning",
      onConfirm: async () => {
        await unblockIpInCsf(targetIp);
        onRefreshState();
        onToast(`Removed ${targetIp} from CSF deny list.`);
      },
    });
  }

  const filteredDeny = security.csfDenyList.filter((item) => {
    const q = denyFilter.trim().toLowerCase();
    if (!q) return true;
    return item.ip.toLowerCase().includes(q) || item.comment.toLowerCase().includes(q);
  });

  const publicPorts = security.listeningPorts.filter((p) => p.exposure === "public");

  return (
    <div className="space-y-6">
      {/* Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400">
            <ShieldAlert className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              CSF Firewall, Intrusion Defense, Ports &amp; Certificates
            </h2>
            <p className="font-mono text-[11px] text-zinc-500">
              Last collected: {formatIsoTime(security.collectedAt)} · {security.csfDenyList.length}{" "}
              blocked · {publicPorts.length} public sockets · {security.aptSecurityUpdatesCount}{" "}
              pending security updates
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleRefresh()}
          disabled={syncing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing ? "Syncing..." : "Sync Security"}
        </button>
      </div>

      {security.error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 font-mono text-xs text-rose-600 dark:text-rose-400">
          Security collector notice: {security.error}
        </div>
      )}

      {/* Manual CSF Block Form + Top SSH Offenders */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-xl border border-zinc-200 bg-white p-4 lg:col-span-5 dark:border-zinc-800/80 dark:bg-[#111114]">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            <Ban className="h-4 w-4 text-rose-500" />
            Block Public IP / CIDR in CSF
          </h3>
          <form
            className="mt-3 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              promptBlockIp(ipInput, commentInput);
            }}
          >
            <div>
              <label
                htmlFor="csf-ip-input"
                className="mb-1 block text-[11px] font-medium text-zinc-500"
              >
                IPv4 / IPv6 / CIDR (Public Only)
              </label>
              <input
                id="csf-ip-input"
                value={ipInput}
                onChange={(e) => setIpInput(e.target.value)}
                placeholder="e.g. 203.0.113.45 or 198.51.100.0/24"
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 font-mono text-xs text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
            <div>
              <label
                htmlFor="csf-comment-input"
                className="mb-1 block text-[11px] font-medium text-zinc-500"
              >
                Audit Reason Comment
              </label>
              <input
                id="csf-comment-input"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                maxLength={80}
                className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-900 outline-none focus:border-sky-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-100"
              />
            </div>
            <button
              type="submit"
              disabled={!ipInput.trim()}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-rose-600 px-3 py-2 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              <ShieldBan className="h-3.5 w-3.5" />
              Add Permanent CSF Deny Rule
            </button>
          </form>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-7 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Recent SSH Brute-Force Offenders ({security.sshFailures.recentFailures24h} events)
            </h3>
            <span className="font-mono text-[11px] text-zinc-500">/var/log/auth.log</span>
          </div>
          <div className="max-h-60 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800/80">
            {security.sshFailures.topOffenders.length === 0 ? (
              <div className="p-5 text-center text-xs text-zinc-500">
                No recent SSH attack spikes recorded in parsed tail.
              </div>
            ) : (
              security.sshFailures.topOffenders.map((off) => (
                <div key={off.ip} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <div className="flex items-center gap-3 font-mono text-xs">
                    <span className="font-semibold text-zinc-900 dark:text-zinc-100">{off.ip}</span>
                    <span className="rounded bg-rose-500/10 px-1.5 py-0.5 text-[11px] text-rose-600 dark:text-rose-400">
                      {off.count} failures
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => promptBlockIp(off.ip, `SSH brute force (${off.count} attempts)`)}
                    className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-medium text-rose-600 hover:bg-rose-500/20 dark:text-rose-400"
                  >
                    Block in CSF
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      {/* CSF Deny List & LFD Log */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-6 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-200 px-4 py-2.5 dark:border-zinc-800/80">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              CSF Blocked IPs ({filteredDeny.length})
            </h3>
            <input
              value={denyFilter}
              onChange={(e) => setDenyFilter(e.target.value)}
              placeholder="Filter IP or comment..."
              aria-label="Filter CSF deny list"
              className="w-44 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
            />
          </div>
          <div className="max-h-72 divide-y divide-zinc-200 overflow-y-auto dark:divide-zinc-800/80">
            {filteredDeny.length === 0 ? (
              <div className="p-5 text-center text-xs text-zinc-500">No blocked entries match.</div>
            ) : (
              filteredDeny.map((item) => (
                <div key={item.ip} className="flex items-center justify-between gap-3 px-4 py-2">
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                      {item.ip}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500">
                      {item.comment || "No comment"}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => promptUnblockIp(item.ip)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  >
                    <Unlock className="h-3 w-3" />
                    Unblock
                  </button>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-6 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              LFD Intrusion Daemon Events
            </h3>
            <span className="font-mono text-[11px] text-zinc-500">/var/log/lfd.log</span>
          </div>
          <pre className="max-h-72 overflow-auto bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">
            {security.lfdRecentBlocks.join("\n") || "No recent LFD block lines."}
          </pre>
        </section>
      </div>

      {/* Listening Ports & SSL + OS Updates */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <section className="rounded-xl border border-zinc-200 bg-white lg:col-span-7 dark:border-zinc-800/80 dark:bg-[#111114]">
          <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-3 dark:border-zinc-800/80">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Globe className="h-4 w-4 text-sky-500" />
              Host Listening TCP Sockets ({security.listeningPorts.length})
            </h3>
            <span className="font-mono text-[11px] text-zinc-500">ss -tlnp</span>
          </div>
          <div className="max-h-72 overflow-y-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-50 font-mono text-[11px] text-zinc-500 dark:bg-zinc-900">
                <tr>
                  <th className="px-4 py-2">Bind Address</th>
                  <th className="px-4 py-2">Port</th>
                  <th className="px-4 py-2">Process</th>
                  <th className="px-4 py-2">Exposure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 font-mono dark:divide-zinc-800/80">
                {security.listeningPorts.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-zinc-500">
                      No listening sockets parsed.
                    </td>
                  </tr>
                ) : (
                  security.listeningPorts.map((lp) => (
                    <tr key={`${lp.localAddr}:${lp.port}`}>
                      <td className="px-4 py-2 text-zinc-700 dark:text-zinc-300">{lp.localAddr}</td>
                      <td className="px-4 py-2 font-semibold text-zinc-900 dark:text-zinc-100">
                        {lp.port}
                      </td>
                      <td className="px-4 py-2 text-zinc-600 dark:text-zinc-400">{lp.process}</td>
                      <td className="px-4 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                            lp.exposure === "public"
                              ? "border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                              : "border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                          }`}
                        >
                          {lp.exposure}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              <Lock className="h-4 w-4 text-emerald-500" />
              Origin SSL Certificates (/etc/letsencrypt)
            </h3>
            <div className="mt-3 space-y-2">
              {security.tlsCerts.length === 0 ? (
                <div className="text-xs text-zinc-500">No local certificates parsed.</div>
              ) : (
                security.tlsCerts.map((cert) => (
                  <div
                    key={cert.name}
                    className="flex items-center justify-between rounded-lg border border-zinc-200/80 px-3 py-2 dark:border-zinc-800"
                  >
                    <div>
                      <div className="font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                        {cert.name}
                      </div>
                      <div className="font-mono text-[10px] text-zinc-500">{cert.expiresAt}</div>
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        cert.daysRemaining < 14
                          ? "bg-rose-500/15 text-rose-500"
                          : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {cert.daysRemaining}d
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                <PackageCheck className="h-4 w-4 text-sky-500" />
                OS Security Packages
              </h3>
              <span className="font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                {security.aptSecurityUpdatesCount} security
              </span>
            </div>
            <div className="mt-2.5 max-h-36 overflow-y-auto font-mono text-[11px] text-zinc-500">
              {security.aptSecurityPackages.length === 0
                ? "System packages up to date."
                : security.aptSecurityPackages.join("\n")}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
