import { Copy, FileCode2, Lock, LockOpen, RefreshCw, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { OpenApiEndpointItem } from "../../shared/types.js";
import { fetchOpenApiCatalog } from "../api.js";

const METHOD_BADGE: Record<string, string> = {
  GET: "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  POST: "border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400",
  PUT: "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  PATCH: "border-purple-500/30 bg-purple-500/10 text-purple-600 dark:text-purple-400",
  DELETE: "border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400",
};

export function ApiExplorerTab({ onToast }: { onToast: (msg: string, isError?: boolean) => void }) {
  const [endpoints, setEndpoints] = useState<OpenApiEndpointItem[]>([]);
  const [specPath, setSpecPath] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [methodFilter, setMethodFilter] = useState("ALL");
  const [tagFilter, setTagFilter] = useState("ALL");

  async function loadSpec() {
    setLoading(true);
    try {
      const data = await fetchOpenApiCatalog();
      setEndpoints(data.endpoints);
      setSpecPath(data.specPath);
      setError(data.error);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load OpenAPI contract");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSpec();
  }, []);

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ep of endpoints) {
      counts.set(ep.tag, (counts.get(ep.tag) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 18);
  }, [endpoints]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return endpoints.filter((ep) => {
      if (methodFilter !== "ALL" && ep.method !== methodFilter) return false;
      if (tagFilter !== "ALL" && ep.tag !== tagFilter) return false;
      if (!q) return true;
      return (
        ep.path.toLowerCase().includes(q) ||
        ep.summary.toLowerCase().includes(q) ||
        ep.tag.toLowerCase().includes(q)
      );
    });
  }, [endpoints, methodFilter, tagFilter, search]);

  function copyCurl(ep: OpenApiEndpointItem) {
    const fullUrl = `https://api.1handindia.com${ep.path}`;
    const cmd = ep.secured
      ? `curl -sS -X ${ep.method} -H "Authorization: Bearer <TOKEN>" "${fullUrl}"`
      : `curl -sS -X ${ep.method} "${fullUrl}"`;
    void navigator.clipboard.writeText(cmd);
    onToast(`Copied ${ep.method} ${ep.path} cURL template.`);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-white p-4 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400">
            <FileCode2 className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Private API Contract Catalog ({endpoints.length} endpoints)
            </h2>
            <p className="font-mono text-[11px] text-zinc-500">
              Source: {specPath || "docs/architecture/contracts/openapi.json"} (Private Zero-Trust
              Only)
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadSpec()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Reload Spec
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2 font-mono text-xs text-amber-600 dark:text-amber-400">
          OpenAPI error: {error}
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3.5 dark:border-zinc-800/80 dark:bg-[#111114]">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-zinc-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search /api/orders, /payments, /vendor..."
            className="w-full rounded-lg border border-zinc-200 bg-zinc-50 py-1.5 pr-3 pl-9 font-mono text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
          />
        </div>

        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
        >
          <option value="ALL">ALL METHODS</option>
          <option value="GET">GET</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="PATCH">PATCH</option>
          <option value="DELETE">DELETE</option>
        </select>

        <select
          value={tagFilter}
          onChange={(e) => setTagFilter(e.target.value)}
          className="rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs outline-none dark:border-zinc-800 dark:bg-zinc-900"
        >
          <option value="ALL">All Tags ({endpoints.length})</option>
          {tags.map(([tag, count]) => (
            <option key={tag} value={tag}>
              {tag} ({count})
            </option>
          ))}
        </select>
      </div>

      {/* Endpoint List */}
      <div className="max-h-[560px] divide-y divide-zinc-200 overflow-y-auto rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800/80 dark:border-zinc-800/80 dark:bg-[#111114]">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-xs text-zinc-500">
            No endpoints matched your search filters.
          </div>
        ) : (
          filtered.slice(0, 250).map((ep) => (
            <div
              key={`${ep.method}:${ep.path}`}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-900/50"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-bold ${
                      METHOD_BADGE[ep.method] || "border-zinc-500/30 text-zinc-400"
                    }`}
                  >
                    {ep.method}
                  </span>
                  <span className="truncate font-mono text-xs font-medium text-zinc-900 dark:text-zinc-100">
                    {ep.path}
                  </span>
                  <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                    {ep.tag}
                  </span>
                  {ep.secured ? (
                    <Lock className="h-3 w-3 text-amber-500" aria-label="Auth required" />
                  ) : (
                    <LockOpen className="h-3 w-3 text-emerald-500" aria-label="Public" />
                  )}
                </div>
                {(ep.summary || ep.parameters.length > 0) && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
                    {ep.summary && <span>{ep.summary}</span>}
                    {ep.parameters.length > 0 && (
                      <span className="font-mono text-[10px] text-zinc-400">
                        params:{" "}
                        {ep.parameters
                          .map((p) => `${p.name}(${p.in}${p.required ? "*" : ""})`)
                          .join(", ")}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => copyCurl(ep)}
                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 px-2.5 py-1 font-mono text-[10px] text-zinc-600 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              >
                <Copy className="h-3 w-3" />
                cURL
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
