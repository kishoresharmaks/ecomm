import { RefreshCw, ScrollText, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ContainerItem } from "../../shared/types.js";
import { fetchLogs, formatIsoTime } from "../api.js";

export function LogsTab({
  containers,
  initialContainer,
}: {
  containers: ContainerItem[];
  initialContainer: string;
}) {
  const [source, setSource] = useState<"auto" | "loki" | "docker">("auto");
  const [container, setContainer] = useState<string>(initialContainer || "all");
  const [search, setSearch] = useState("");
  const [minutes, setMinutes] = useState(60);
  const [limit, setLimit] = useState(120);
  const [autoPoll, setAutoPoll] = useState(true);
  const [activeSource, setActiveSource] = useState<"loki" | "docker">("loki");
  const [lokiError, setLokiError] = useState<string | null>(null);
  const [lines, setLines] = useState<Array<{ ts: string; stream: string; line: string }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (initialContainer) {
      setContainer(initialContainer);
    }
  }, [initialContainer]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchLogs({ source, container, search, minutes, limit });
      setLines(res.lines);
      setActiveSource(res.source);
      setLokiError(res.lokiError);
    } catch (err) {
      setLokiError(err instanceof Error ? err.message : "Failed to fetch logs");
    } finally {
      setLoading(false);
    }
  }, [source, container, search, minutes, limit]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!autoPoll) return;
    const id = setInterval(() => void load(), 5000);
    return () => clearInterval(id);
  }, [autoPoll, load]);

  const allowlistedContainers = containers.filter((c) => c.restartAllowed);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">Source</label>
            <select
              value={source}
              onChange={(e) => setSource(e.target.value as "auto" | "loki" | "docker")}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value="auto">Auto (Loki -&gt; Docker fallback)</option>
              <option value="loki">Loki LogQL</option>
              <option value="docker">Docker Socket Direct</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">Container</label>
            <select
              value={container}
              onChange={(e) => setContainer(e.target.value)}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value="all">All Docker + Host Logs</option>
              {allowlistedContainers.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">Window</label>
            <select
              value={minutes}
              onChange={(e) => setMinutes(Number(e.target.value))}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value={15}>15m</option>
              <option value={60}>1h</option>
              <option value={360}>6h</option>
              <option value={1440}>24h</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">Limit</label>
            <select
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
            >
              <option value={100}>100</option>
              <option value={200}>200</option>
              <option value={250}>250</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-medium text-zinc-500">Filter</label>
            <div className="relative">
              <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="ERROR, webhook, 500..."
                className="w-52 rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-2.5 pl-8 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-medium ${
              activeSource === "loki"
                ? "border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                : "border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400"
            }`}
          >
            SOURCE: {activeSource.toUpperCase()}
          </span>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={autoPoll}
              onChange={(e) => setAutoPoll(e.target.checked)}
              className="rounded border-zinc-300"
            />
            5s Auto
          </label>

          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {loading ? "Querying..." : "Query"}
          </button>
        </div>
      </div>

      {lokiError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 font-mono text-xs text-amber-600 dark:text-amber-400">
          {lokiError}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 dark:border-zinc-800/80">
        <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-2 text-[11px] text-zinc-400">
          <span className="flex items-center gap-1.5 font-mono">
            <ScrollText className="h-3.5 w-3.5" />
            {lines.length} log entries shown (newest first)
          </span>
          <span className="font-mono">Container: {container}</span>
        </div>

        <div className="max-h-[560px] divide-y divide-zinc-900 overflow-y-auto font-mono text-[11px] leading-relaxed">
          {lines.length === 0 ? (
            <div className="p-8 text-center text-zinc-500">
              No logs matched this query window.
            </div>
          ) : (
            lines.map((row, idx) => {
              const isErr = /(error|fatal|exception|unhandled|critical)/i.test(row.line);
              const isWarn = /(warn|timeout|retry|degraded)/i.test(row.line);
              return (
                <div
                  key={`${row.ts}-${idx}`}
                  className={`flex gap-3 px-4 py-1.5 ${
                    isErr ? "bg-rose-950/30" : isWarn ? "bg-amber-950/20" : ""
                  }`}
                >
                  <span className="w-40 shrink-0 truncate text-zinc-500">
                    {row.ts ? formatIsoTime(row.ts) : "--"}
                  </span>
                  <span className="w-36 shrink-0 truncate text-sky-400">{row.stream}</span>
                  <span
                    className={`min-w-0 break-all ${
                      isErr ? "text-rose-300" : isWarn ? "text-amber-200" : "text-zinc-200"
                    }`}
                  >
                    {row.line}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
