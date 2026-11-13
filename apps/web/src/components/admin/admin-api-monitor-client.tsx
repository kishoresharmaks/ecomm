"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  Flame,
  Gauge,
  KeyRound,
  Play,
  RefreshCw,
  Search,
  ShieldCheck,
  Terminal,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import { Button, cn } from "@indihub/ui";
import { apiBaseUrl, buildAuthHeaders } from "@/lib/api";
import { useAdminAuth } from "./admin-auth-context";
import {
  API_ENDPOINTS_REGISTRY,
  GROUP_OPTIONS,
  buildCurlCommand,
  computeTelemetryStats,
  formatResponseBodyPreview,
  type ApiGroup,
  type EndpointDefinition,
  type EndpointProbeResult,
} from "./admin-api-monitor-registry";

export function AdminApiMonitorClient() {
  const auth = useAdminAuth();
  const [results, setResults] = useState<Record<string, EndpointProbeResult>>({});
  const [selectedGroup, setSelectedGroup] = useState<ApiGroup>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "SUCCESS" | "WARNING" | "ERROR" | "UNCHECKED">("ALL");
  const [isBenchmarking, setIsBenchmarking] = useState(false);
  const [benchmarkProgress, setBenchmarkProgress] = useState<{ current: number; total: number } | null>(null);
  const [sendAuthHeader, setSendAuthHeader] = useState(true);
  const [autoRefreshInterval, setAutoRefreshInterval] = useState<number | null>(null);
  const [inspectedEndpoint, setInspectedEndpoint] = useState<EndpointDefinition | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const initialRunTriggeredRef = useRef(false);

  // Initialize empty state for all endpoints
  useEffect(() => {
    const initial: Record<string, EndpointProbeResult> = {};
    for (const ep of API_ENDPOINTS_REGISTRY) {
      initial[ep.id] = {
        status: "IDLE",
        statusCode: null,
        statusText: null,
        latencyMs: null,
        payloadSizeBytes: null,
        responseHeaders: {},
        responseBodyPreview: null,
        checkedAt: null,
        errorMessage: null,
      };
    }
    setResults(initial);
  }, []);

  // Ping a single endpoint with microsecond-level timing
  const probeEndpoint = useCallback(
    async (endpoint: EndpointDefinition, useToken: boolean): Promise<EndpointProbeResult> => {
      const fullUrl = `${apiBaseUrl.replace(/\/$/, "")}${endpoint.path}`;
      const token = auth.token;

      if (endpoint.authRequired && !auth.isAuthenticated) {
        const result: EndpointProbeResult = {
          status: "SKIPPED",
          statusCode: null,
          statusText: "Authentication required",
          latencyMs: null,
          payloadSizeBytes: null,
          responseHeaders: {},
          responseBodyPreview: null,
          checkedAt: new Date().toLocaleTimeString(),
          errorMessage: "Sign in with an administrator session to probe this protected endpoint.",
        };
        setResults((prev) => ({ ...prev, [endpoint.id]: result }));
        return result;
      }

      setResults((prev) => ({
        ...prev,
        [endpoint.id]: {
          ...(prev[endpoint.id] || {
            statusCode: null,
            statusText: null,
            latencyMs: null,
            payloadSizeBytes: null,
            responseHeaders: {},
            responseBodyPreview: null,
            checkedAt: null,
            errorMessage: null,
          }),
          status: "PENDING",
        },
      }));

      const headers: Record<string, string> = {
        Accept: "application/json",
      };

      if (useToken && token) {
        Object.assign(headers, await buildAuthHeaders({ bearerToken: token }));
      }

      const startTime = performance.now();
      try {
        const response = await fetch(fullUrl, {
          method: endpoint.method,
          headers,
          credentials: "include",
        });

        const duration = Math.round(performance.now() - startTime);
        const headersObj: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          headersObj[key] = value;
        });

        const rawText = await response.text();
        const payloadSize = new Blob([rawText]).size;

        const preview = formatResponseBodyPreview(rawText);

        const isExpected = endpoint.expectedStatus.includes(response.status);
        let status: "SUCCESS" | "WARNING" | "ERROR" = "SUCCESS";

        if (response.status >= 500) {
          status = "ERROR";
        } else if (!isExpected) {
          status = "WARNING";
        } else if (duration > 600) {
          status = "WARNING";
        }

        const result: EndpointProbeResult = {
          status,
          statusCode: response.status,
          statusText: response.statusText || String(response.status),
          latencyMs: duration,
          payloadSizeBytes: payloadSize,
          responseHeaders: headersObj,
          responseBodyPreview: preview,
          checkedAt: new Date().toLocaleTimeString(),
          errorMessage: null,
        };

        setResults((prev) => ({ ...prev, [endpoint.id]: result }));
        return result;
      } catch (err: unknown) {
        const duration = Math.round(performance.now() - startTime);
        const message = err instanceof Error ? err.message : "Failed to connect to API endpoint";

        const result: EndpointProbeResult = {
          status: "ERROR",
          statusCode: null,
          statusText: "Network Error",
          latencyMs: duration,
          payloadSizeBytes: null,
          responseHeaders: {},
          responseBodyPreview: null,
          checkedAt: new Date().toLocaleTimeString(),
          errorMessage: message,
        };

        setResults((prev) => ({ ...prev, [endpoint.id]: result }));
        return result;
      }
    },
    [auth.isAuthenticated, auth.token],
  );

  // Benchmarking / Batch ping
  const runBatchProbe = useCallback(
    async (targets: EndpointDefinition[]) => {
      if (isBenchmarking || targets.length === 0) return;
      setIsBenchmarking(true);
      setBenchmarkProgress({ current: 0, total: targets.length });

      const CONCURRENCY = 3;
      let index = 0;

      async function worker() {
        while (index < targets.length) {
          const currentIndex = index++;
          const target = targets[currentIndex];
          if (!target) break;

          await probeEndpoint(target, sendAuthHeader);
          setBenchmarkProgress({ current: currentIndex + 1, total: targets.length });
        }
      }

      const workers = Array.from({ length: Math.min(CONCURRENCY, targets.length) }, () => worker());
      await Promise.all(workers);

      setIsBenchmarking(false);
      setBenchmarkProgress(null);
    },
    [isBenchmarking, probeEndpoint, sendAuthHeader],
  );

  // Auto-ping core endpoints on initial page open
  useEffect(() => {
    if (!initialRunTriggeredRef.current && auth.isReady) {
      initialRunTriggeredRef.current = true;
      const initialTargets = API_ENDPOINTS_REGISTRY.filter(
        (ep) => ep.group === "CORE_HEALTH" || ep.group === "STOREFRONT",
      );
      runBatchProbe(initialTargets);
    }
  }, [auth.isReady, runBatchProbe]);

  // Periodic Auto-Refresh handling
  useEffect(() => {
    if (!autoRefreshInterval) return;
    const interval = setInterval(() => {
      runBatchProbe(API_ENDPOINTS_REGISTRY.slice(0, 10));
    }, autoRefreshInterval);
    return () => clearInterval(interval);
  }, [autoRefreshInterval, runBatchProbe]);

  // Filtered endpoints
  const filteredEndpoints = useMemo(() => {
    return API_ENDPOINTS_REGISTRY.filter((ep) => {
      if (selectedGroup !== "ALL" && ep.group !== selectedGroup) return false;

      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase();
        const matchName = ep.name.toLowerCase().includes(query);
        const matchPath = ep.path.toLowerCase().includes(query);
        const matchDesc = ep.description.toLowerCase().includes(query);
        if (!matchName && !matchPath && !matchDesc) return false;
      }

      if (statusFilter !== "ALL") {
        const res = results[ep.id];
        if (statusFilter === "UNCHECKED" && (!res || res.status === "IDLE")) return true;
        if (statusFilter === "SUCCESS" && res?.status === "SUCCESS") return true;
        if (statusFilter === "UNCHECKED" && res?.status === "SKIPPED") return true;
        if (statusFilter === "WARNING" && res?.status === "WARNING") return true;
        if (statusFilter === "ERROR" && res?.status === "ERROR") return true;
        return false;
      }

      return true;
    });
  }, [results, searchQuery, selectedGroup, statusFilter]);

  // Telemetry Aggregations
  const stats = useMemo(() => computeTelemetryStats(results), [results]);

  // Export diagnostic report
  function exportReport() {
    const report = {
      timestamp: new Date().toISOString(),
      apiBaseUrl,
      adminUser: auth.user ? { email: auth.user.email, roles: auth.user.roles } : "UNAUTHENTICATED",
      metrics: stats,
      endpoints: API_ENDPOINTS_REGISTRY.map((ep) => ({
        ...ep,
        result: results[ep.id] || null,
      })),
    };

    const blob = new Blob([JSON.stringify(report, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `1handindia-api-telemetry-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function copyToClipboard(text: string, key: string) {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <div className="space-y-6">
      {/* 1. Header & Live Admin Auto-Login Status Bar */}
      <div className="rounded-2xl border border-[#ED3500]/20 bg-gradient-to-r from-white via-[#FFF7F4] to-[#FFF1EC] p-5 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#ED3500] text-white shadow-md shadow-[#ED3500]/25">
              <Activity className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2.5">
                <h2 className="text-xl font-bold tracking-tight text-[#101828]">
                  Production API Telemetry & Latency Monitor
                </h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Live Diagnostic Probe
                </span>
              </div>
              <p className="mt-1 text-xs text-[#475467]">
                Target Origin: <code className="rounded bg-white px-1.5 py-0.5 font-mono text-[#ED3500] border border-[#ED3500]/20">{apiBaseUrl}</code>
                {" • "}
                Real-time round-trip latency, HTTP status compliance, and payload verification.
              </p>
            </div>
          </div>

          {/* Admin Auto-Login Credential Badge */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3.5 py-2 text-xs">
              <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
              <div>
                <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                  <span>Admin Session Connected</span>
                  <span className="rounded bg-emerald-200/70 px-1 py-0.2 text-[10px] text-emerald-800">
                    {auth.user?.roles?.[0] || "ADMIN"}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-700">
                  {auth.user?.email || "admin@1handindia.com"}
                  {auth.token && (
                    <span className="ml-1 text-emerald-600 font-mono">
                      (Token: ••••{auth.token.slice(-4)})
                    </span>
                  )}
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer select-none rounded-xl border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-[#344054] shadow-sm hover:bg-gray-50">
              <input
                type="checkbox"
                checked={sendAuthHeader}
                onChange={(e) => setSendAuthHeader(e.target.checked)}
                className="h-4 w-4 rounded border-gray-300 text-[#ED3500] focus:ring-[#ED3500]"
              />
              <span>Send Admin Bearer Auth</span>
            </label>
          </div>
        </div>
      </div>

      {/* 2. Top-Level Executive KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-6">
        {/* System Health Score */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-[#475467]">
            <span>System Health</span>
            <Gauge className="h-4 w-4 text-[#ED3500]" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={cn(
                "text-2xl font-extrabold",
                stats.healthScore >= 90
                  ? "text-emerald-600"
                  : stats.healthScore >= 70
                    ? "text-amber-600"
                    : "text-rose-600",
              )}
            >
              {stats.healthScore}%
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#475467]">
            {stats.successful} of {stats.totalChecked} passing
          </p>
        </div>

        {/* Avg Latency */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-[#475467]">
            <span>Avg Response Latency</span>
            <Clock className="h-4 w-4 text-blue-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-[#101828]">
              {stats.avgLatency}
            </span>
            <span className="text-xs text-[#475467]">ms</span>
          </div>
          <p className="mt-1 text-[11px] text-[#475467]">Mean round-trip time</p>
        </div>

        {/* p95 Latency */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-[#475467]">
            <span>p95 Latency</span>
            <Flame className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-[#101828]">
              {stats.p95Latency}
            </span>
            <span className="text-xs text-[#475467]">ms</span>
          </div>
          <p className="mt-1 text-[11px] text-[#475467]">95% faster than this</p>
        </div>

        {/* Fastest Endpoint */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-[#475467]">
            <span>Best (Min)</span>
            <Zap className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span className="text-2xl font-extrabold text-emerald-600">
              {stats.minLatency}
            </span>
            <span className="text-xs text-[#475467]">ms</span>
          </div>
          <p className="mt-1 text-[11px] text-[#475467]">Fastest measured route</p>
        </div>

        {/* Degraded / Warning Routes */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-[#475467]">
            <span>Warnings / Slow</span>
            <AlertTriangle className="h-4 w-4 text-amber-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={cn(
                "text-2xl font-extrabold",
                stats.warnings > 0 ? "text-amber-600" : "text-[#101828]",
              )}
            >
              {stats.warnings}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#475467]">&gt;600ms or mismatch</p>
        </div>

        {/* Errors / Offline */}
        <div className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <div className="flex items-center justify-between text-xs text-[#475467]">
            <span>Errors / Offline</span>
            <XCircle className="h-4 w-4 text-rose-500" />
          </div>
          <div className="mt-2 flex items-baseline gap-1.5">
            <span
              className={cn(
                "text-2xl font-extrabold",
                stats.errors > 0 ? "text-rose-600" : "text-emerald-600",
              )}
            >
              {stats.errors}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-[#475467]">5xx or network drops</p>
        </div>
      </div>

      {/* 3. Action Bar: Controls, Benchmark Trigger, Search, and Filters */}
      <div className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm space-y-3.5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          {/* Main Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <Button
              type="button"
              onClick={() => runBatchProbe(filteredEndpoints)}
              disabled={isBenchmarking || filteredEndpoints.length === 0}
              className="bg-[#ED3500] hover:bg-[#d43000] text-white shadow-sm inline-flex items-center gap-2"
            >
              {isBenchmarking ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>
                    Testing ({benchmarkProgress?.current || 0}/{benchmarkProgress?.total || 0})...
                  </span>
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-white" />
                  <span>Run Full Benchmark ({filteredEndpoints.length} routes)</span>
                </>
              )}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => runBatchProbe(API_ENDPOINTS_REGISTRY.filter((ep) => ep.group === "CORE_HEALTH"))}
              disabled={isBenchmarking}
              className="inline-flex items-center gap-1.5 text-xs"
            >
              <Zap className="h-3.5 w-3.5 text-amber-500" />
              <span>Ping Health Only</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={exportReport}
              className="inline-flex items-center gap-1.5 text-xs text-[#475467]"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export Audit JSON</span>
            </Button>
          </div>

          {/* Auto Refresh Toggle */}
          <div className="flex items-center gap-2 text-xs text-[#475467]">
            <span>Auto Polling:</span>
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
              <button
                type="button"
                onClick={() => setAutoRefreshInterval(null)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition",
                  autoRefreshInterval === null ? "bg-white text-[#101828] shadow-sm" : "text-[#475467] hover:text-[#101828]",
                )}
              >
                Off
              </button>
              <button
                type="button"
                onClick={() => setAutoRefreshInterval(30000)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition",
                  autoRefreshInterval === 30000 ? "bg-white text-[#101828] shadow-sm" : "text-[#475467] hover:text-[#101828]",
                )}
              >
                30s
              </button>
              <button
                type="button"
                onClick={() => setAutoRefreshInterval(60000)}
                className={cn(
                  "rounded-md px-2.5 py-1 text-xs font-medium transition",
                  autoRefreshInterval === 60000 ? "bg-white text-[#101828] shadow-sm" : "text-[#475467] hover:text-[#101828]",
                )}
              >
                60s
              </button>
            </div>
          </div>
        </div>

        {/* Filter & Search Bar */}
        <div className="grid grid-cols-1 gap-3 pt-2 border-t border-gray-100 sm:grid-cols-12">
          {/* Search Input */}
          <div className="relative sm:col-span-5">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by route, path, or description (e.g. /health, sellers)..."
              className="w-full rounded-xl border border-gray-200 bg-[#FFFCFB] py-2 pl-9 pr-3 text-xs text-[#101828] placeholder-gray-400 focus:border-[#ED3500] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#ED3500]"
            />
          </div>

          {/* Group Dropdown */}
          <div className="sm:col-span-4">
            <select
              value={selectedGroup}
              onChange={(e) => setSelectedGroup(e.target.value as ApiGroup)}
              className="w-full rounded-xl border border-gray-200 bg-[#FFFCFB] py-2 px-3 text-xs text-[#101828] focus:border-[#ED3500] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#ED3500]"
            >
              {GROUP_OPTIONS.map((g) => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>

          {/* Status Filter */}
          <div className="sm:col-span-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              className="w-full rounded-xl border border-gray-200 bg-[#FFFCFB] py-2 px-3 text-xs text-[#101828] focus:border-[#ED3500] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#ED3500]"
            >
              <option value="ALL">Status: All</option>
              <option value="SUCCESS">Status: Passing (2xx)</option>
              <option value="WARNING">Status: Warning / Slow</option>
              <option value="ERROR">Status: Errors (5xx/Drops)</option>
              <option value="UNCHECKED">Status: Unchecked</option>
            </select>
          </div>
        </div>
      </div>

      {/* 4. Telemetry Endpoint Table */}
      <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-gray-200 bg-[#FAF9F8] font-semibold text-[#475467]">
                <th className="py-3 px-4 w-12 text-center">Status</th>
                <th className="py-3 px-4 w-20">Method</th>
                <th className="py-3 px-4">Endpoint Path & Name</th>
                <th className="py-3 px-4 w-36">Category</th>
                <th className="py-3 px-4 w-32 text-right">Latency (ms)</th>
                <th className="py-3 px-4 w-28 text-center">Payload</th>
                <th className="py-3 px-4 w-28 text-center">Last Checked</th>
                <th className="py-3 px-4 w-36 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredEndpoints.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#475467]">
                    <Activity className="mx-auto h-8 w-8 text-gray-300" />
                    <p className="mt-2 font-medium">No endpoints match your filters.</p>
                    <p className="text-xs text-gray-400">Try clearing the search query or group filter.</p>
                  </td>
                </tr>
              ) : (
                filteredEndpoints.map((ep) => {
                  const result = results[ep.id] || {
                    status: "IDLE",
                    statusCode: null,
                    statusText: null,
                    latencyMs: null,
                    payloadSizeBytes: null,
                    responseHeaders: {},
                    responseBodyPreview: null,
                    checkedAt: null,
                    errorMessage: null,
                  };

                  const isPending = result.status === "PENDING";

                  return (
                    <tr
                      key={ep.id}
                      className={cn(
                        "hover:bg-[#FFFCFB] transition group",
                        isPending && "bg-amber-50/30",
                      )}
                    >
                      {/* Status Icon */}
                      <td className="py-3 px-4 text-center">
                        {result.status === "PENDING" && (
                          <RefreshCw className="h-4 w-4 mx-auto animate-spin text-[#ED3500]" />
                        )}
                        {result.status === "SKIPPED" && (
                          <span
                            title={result.errorMessage ?? "Authentication required"}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-gray-200 bg-gray-50 text-[10px] font-bold text-gray-500"
                          >
                            —
                          </span>
                        )}
                        {result.status === "SUCCESS" && (
                          <span
                            title={`${result.statusCode} ${result.statusText}`}
                            className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 font-bold text-[11px]"
                          >
                            {result.statusCode || "✓"}
                          </span>
                        )}
                        {result.status === "WARNING" && (
                          <span
                            title={`${result.statusCode} ${result.statusText}`}
                            className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-amber-50 text-amber-600 border border-amber-200 font-bold text-[11px]"
                          >
                            {result.statusCode || "!"}
                          </span>
                        )}
                        {result.status === "ERROR" && (
                          <span
                            title={result.errorMessage || `${result.statusCode} ${result.statusText}`}
                            className="inline-flex items-center justify-center h-6 w-6 rounded-full bg-rose-50 text-rose-600 border border-rose-200 font-bold text-[11px]"
                          >
                            {result.statusCode || "✕"}
                          </span>
                        )}
                        {result.status === "IDLE" && (
                          <span className="inline-block h-2 w-2 rounded-full bg-gray-300" />
                        )}
                      </td>

                      {/* Method */}
                      <td className="py-3 px-4 font-mono font-bold text-[11px]">
                        <span
                          className={cn(
                            "rounded px-1.5 py-0.5",
                            ep.method === "GET"
                              ? "bg-blue-50 text-blue-700 border border-blue-200"
                              : "bg-emerald-50 text-emerald-700 border border-emerald-200",
                          )}
                        >
                          {ep.method}
                        </span>
                      </td>

                      {/* Endpoint Details */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-[#101828] group-hover:text-[#ED3500] transition">
                            {ep.name}
                          </span>
                          {ep.authRequired && (
                            <span
                              title="Protected route: requires Admin or User bearer token"
                              className="inline-flex items-center gap-0.5 rounded bg-gray-100 px-1 py-0.2 text-[10px] text-gray-600 border border-gray-200"
                            >
                              <KeyRound className="h-2.5 w-2.5" />
                              Auth
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-[#475467]">
                          {ep.path}
                        </div>
                        <div className="mt-0.5 text-[11px] text-gray-500 line-clamp-1">
                          {ep.description}
                        </div>
                      </td>

                      {/* Group */}
                      <td className="py-3 px-4 text-[#475467]">
                        <span className="rounded-md bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-700 border border-gray-200">
                          {ep.groupLabel}
                        </span>
                      </td>

                      {/* Latency */}
                      <td className="py-3 px-4 text-right">
                        {result.latencyMs !== null ? (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1 font-mono font-bold text-xs rounded-md px-2 py-0.5 border",
                              result.latencyMs < 150
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                                : result.latencyMs < 350
                                  ? "bg-teal-50 text-teal-700 border-teal-200"
                                  : result.latencyMs < 600
                                    ? "bg-amber-50 text-amber-700 border-amber-200"
                                    : "bg-rose-50 text-rose-700 border-rose-200",
                            )}
                          >
                            <Clock className="h-3 w-3" />
                            {result.latencyMs} ms
                          </span>
                        ) : (
                          <span className="font-mono text-gray-300">—</span>
                        )}
                      </td>

                      {/* Payload Size */}
                      <td className="py-3 px-4 text-center font-mono text-[11px] text-[#475467]">
                        {result.payloadSizeBytes !== null ? (
                          result.payloadSizeBytes < 1024 ? (
                            `${result.payloadSizeBytes} B`
                          ) : (
                            `${(result.payloadSizeBytes / 1024).toFixed(1)} KB`
                          )
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>

                      {/* Last Checked */}
                      <td className="py-3 px-4 text-center font-mono text-[11px] text-gray-500">
                        {result.checkedAt || "Never"}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => probeEndpoint(ep, sendAuthHeader)}
                          disabled={isPending}
                          className="text-[11px] h-7 px-2 border-gray-200 text-[#101828] hover:border-[#ED3500] hover:text-[#ED3500]"
                        >
                          {isPending ? (
                            <RefreshCw className="h-3 w-3 animate-spin" />
                          ) : (
                            "Ping"
                          )}
                        </Button>

                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          onClick={() => setInspectedEndpoint(ep)}
                          className="text-[11px] h-7 px-2 text-[#475467] hover:text-[#101828]"
                        >
                          Inspect
                        </Button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 5. Detailed Inspection Slide-over / Modal */}
      {inspectedEndpoint && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-3xl rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            {/* Modal Header */}
            <div className="flex items-start justify-between border-b border-gray-100 pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-xs font-bold text-blue-700 border border-blue-200">
                    {inspectedEndpoint.method}
                  </span>
                  <h3 className="text-base font-bold text-[#101828]">
                    {inspectedEndpoint.name}
                  </h3>
                </div>
                <p className="mt-1 font-mono text-xs text-[#ED3500]">
                  {apiBaseUrl}{inspectedEndpoint.path}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setInspectedEndpoint(null)}
                className="rounded-lg p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Quick Metrics Banner */}
            {results[inspectedEndpoint.id] && (
              <div className="grid grid-cols-3 gap-3 rounded-xl bg-gray-50 p-3 text-xs">
                <div>
                  <span className="text-gray-500">Status Code:</span>
                  <div className="font-bold text-[#101828]">
                    {results[inspectedEndpoint.id]?.statusCode ?? "N/A"}{" "}
                    <span className="text-gray-500 font-normal">
                      ({results[inspectedEndpoint.id]?.statusText ?? "None"})
                    </span>
                  </div>
                </div>
                <div>
                  <span className="text-gray-500">Latency:</span>
                  <div className="font-bold text-emerald-600 font-mono">
                    {results[inspectedEndpoint.id]?.latencyMs ?? "—"} ms
                  </div>
                </div>
                <div>
                  <span className="text-gray-500">Payload Size:</span>
                  <div className="font-bold text-[#101828] font-mono">
                    {results[inspectedEndpoint.id]?.payloadSizeBytes
                      ? `${(results[inspectedEndpoint.id]!.payloadSizeBytes! / 1024).toFixed(2)} KB`
                      : "0 B"}
                  </div>
                </div>
              </div>
            )}

            {/* cURL Command Generator */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#101828]">
                <span className="flex items-center gap-1.5">
                  <Terminal className="h-3.5 w-3.5 text-gray-500" />
                  Terminal cURL Command (With Active Admin Token)
                </span>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      buildCurlCommand(apiBaseUrl, inspectedEndpoint, auth.token, sendAuthHeader),
                      "curl",
                    )
                  }
                  className="inline-flex items-center gap-1 text-[11px] text-[#ED3500] hover:underline"
                >
                  {copiedKey === "curl" ? (
                    <>
                      <Check className="h-3 w-3" /> Copied!
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy cURL
                    </>
                  )}
                </button>
              </div>
              <pre className="rounded-xl border border-gray-800 bg-[#0F172A] p-3 font-mono text-[11px] text-gray-200 overflow-x-auto">
                {buildCurlCommand(apiBaseUrl, inspectedEndpoint, auth.token, sendAuthHeader)}
              </pre>
            </div>

            {/* Response Payload Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold text-[#101828]">
                <span>Response Body Preview</span>
                {results[inspectedEndpoint.id]?.responseBodyPreview && (
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        results[inspectedEndpoint.id]?.responseBodyPreview || "",
                        "response",
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] text-[#ED3500] hover:underline"
                  >
                    {copiedKey === "response" ? (
                      <>
                        <Check className="h-3 w-3" /> Copied!
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" /> Copy JSON
                      </>
                    )}
                  </button>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-gray-200 bg-[#FAF9F8] p-3 font-mono text-[11px] text-[#101828]">
                {results[inspectedEndpoint.id]?.responseBodyPreview ? (
                  <pre>{results[inspectedEndpoint.id]?.responseBodyPreview}</pre>
                ) : (
                  <span className="text-gray-400">
                    No response data available. Click &quot;Test Now&quot; to probe this route.
                  </span>
                )}
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setInspectedEndpoint(null)}
              >
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => probeEndpoint(inspectedEndpoint, sendAuthHeader)}
                className="bg-[#ED3500] hover:bg-[#d43000] text-white"
              >
                Test Now
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
