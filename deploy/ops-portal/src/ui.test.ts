import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PortalSnapshot } from "../shared/types.js";
import { App } from "./App.js";
import { formatBytes, formatDuration, formatIsoTime, formatUnixTs } from "./api.js";
import { ApiExplorerTab } from "./components/ApiExplorerTab.js";
import { BackupsTab } from "./components/BackupsTab.js";
import { CommandPalette } from "./components/CommandPalette.js";
import { ConfirmModal } from "./components/ConfirmModal.js";
import { ContainersTab } from "./components/ContainersTab.js";
import { ErrorTrackerTab } from "./components/ErrorTrackerTab.js";
import { LogsTab } from "./components/LogsTab.js";
import { OverviewTab } from "./components/OverviewTab.js";
import { SecurityTab } from "./components/SecurityTab.js";

const SAMPLE_SNAPSHOT: PortalSnapshot = {
  eventId: 42,
  generatedAt: "2026-12-09T05:10:00.000Z",
  userEmail: "krishkishoreks@gmail.com",
  activeSlot: "green",
  overallStatus: "up",
  host: {
    hostname: "indihub-vps",
    uptimeSeconds: 90_000,
    load1m: 0.42,
    load5m: 0.39,
    load15m: 0.35,
    cpuCores: 4,
    memTotalBytes: 8 * 1024 ** 3,
    memAvailableBytes: 5 * 1024 ** 3,
    memUsedPercent: 37.5,
    diskTotalBytes: 100 * 1024 ** 3,
    diskUsedBytes: 30 * 1024 ** 3,
    diskFreeBytes: 70 * 1024 ** 3,
    diskUsedPercent: 30,
  },
  probes: [
    {
      id: "web-public",
      label: "Public Storefront (1handindia.com)",
      category: "public",
      target: "https://1handindia.com/",
      status: "up",
      httpStatus: 200,
      latencyMs: 32,
      sslDaysRemaining: 62,
      sslValidTo: "2027-02-10T00:00:00.000Z",
      detail: "HTTP 200",
      checkedAt: "2026-12-09T05:10:00.000Z",
    },
  ],
  containers: [
    {
      id: "c1234567890a",
      name: "indihub-api-green",
      image: "indihub-api:latest",
      state: "running",
      statusText: "Up 2 days (healthy)",
      health: "healthy",
      project: "indihub",
      service: "api-green",
      createdAt: 1_800_000_000,
      restartAllowed: true,
    },
  ],
  systemdUnits: [
    {
      name: "indihub-ops.service",
      activeState: "active",
      subState: "running",
      nextElapse: null,
      lastTrigger: null,
    },
  ],
  alerts: { sourceStatus: "ok", error: null, items: [] },
  backups: {
    metrics: {
      lastStatus: 1,
      lastAttemptTs: 1_800_000_000,
      lastSuccessTs: 1_800_000_000,
      durationSec: 22,
      localBytes: 24_920_985,
      r2Configured: true,
      r2SnapshotCount: 1,
      restoreTestLastStatus: 1,
      restoreTestLastSuccessTs: 1_800_000_000,
      restoreTestDurationSec: 70,
      restoreTestTablesProd: 212,
      restoreTestTablesStaging: 214,
      restoreTestUsersProd: 18,
      restoreTestUsersStaging: 20,
    },
    r2Snapshots: [
      {
        id: "84def3c500000000000000000000000000000000000000000000000000000000",
        shortId: "84def3c5",
        time: "2026-12-09T05:23:45.000Z",
        hostname: "indihub-vps",
        tags: ["daily", "1handindia"],
        paths: ["/var/backups/indihub/daily/2026-12-09_042328Z"],
      },
    ],
    r2LastSyncedAt: "2026-12-09T05:24:00.000Z",
    r2SyncError: null,
    r2RestoreSizeBytes: 69_700_000,
    r2FileCount: 252,
    localBackups: [
      {
        stamp: "2026-12-09_042328Z",
        sizeBytes: 24_920_985,
        files: ["postgres/indihub.dump", "postgres/SHA256SUMS"],
        checksumValid: true,
      },
    ],
    backupLogTail: ["Backup completed successfully"],
    restoreLogTail: ["Monthly pg_restore drill passed"],
    activeJob: null,
  },
  security: {
    collectedAt: "2026-12-09T05:10:00.000Z",
    error: null,
    csfDenyList: [{ ip: "198.51.100.99", comment: "SSH brute force" }],
    lfdRecentBlocks: ["lfd[123]: *Blocked* 198.51.100.99"],
    sshFailures: {
      recentFailures24h: 14,
      topOffenders: [{ ip: "198.51.100.99", count: 14 }],
      recentLines: [],
    },
    listeningPorts: [
      { proto: "LISTEN", localAddr: "127.0.0.1", port: 3500, process: "node", exposure: "loopback" },
    ],
    tlsCerts: [{ name: "1handindia.com", expiresAt: "Feb 10 00:00:00 2027 GMT", daysRemaining: 62 }],
    aptSecurityUpdatesCount: 0,
    aptSecurityPackages: [],
  },
  auditLog: [],
  auditIntegrity: {
    status: "ok",
    totalRecords: 0,
    verifiedChainRecords: 0,
    corruptedLines: 0,
    chainValid: true,
    lastHash: null,
  },
  errorsSummary: {
    totalTracked: 1,
    openCount: 1,
    acknowledgedCount: 0,
    resolvedCount: 0,
    ignoredCount: 0,
    criticalOpenCount: 1,
    last24hOccurrences: 4,
    lastIngestedAt: "2026-12-09T05:10:00.000Z",
    sourceMode: "loki",
    ingestError: null,
  },
  recentErrors: [
    {
      id: "abcdef123456",
      fingerprint: "abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890",
      title: "InternalServerErrorException — POST /api/orders",
      message: "Database pool exhausted",
      severity: "critical",
      category: "api",
      service: "indihub-api",
      sources: ["indihub-api-green"],
      latestSource: "indihub-api-green",
      status: "open",
      occurrenceCount: 4,
      firstSeenAt: "2026-12-09T05:00:00.000Z",
      lastSeenAt: "2026-12-09T05:10:00.000Z",
      statusCode: 500,
      method: "POST",
      path: "/api/orders",
      errorName: "InternalServerErrorException",
      stackPreview: "Error: Database pool exhausted\n  at OrdersService.create (orders.service.ts:42:11)",
      samples: [
        {
          eventKey: "evt-1",
          timestamp: "2026-12-09T05:10:00.000Z",
          source: "indihub-api-green",
          line: '{"level":50,"msg":"http.request.failed"}',
          requestId: "req-123",
          statusCode: 500,
          method: "POST",
          path: "/api/orders",
        },
      ],
      acknowledgedAt: null,
      acknowledgedBy: null,
      resolvedAt: null,
      resolvedBy: null,
      note: null,
      reopenedCount: 0,
    },
  ],
  syncStatus: {
    probesLastAt: "2026-12-09T05:10:00.000Z",
    securityLastAt: "2026-12-09T05:10:00.000Z",
    r2LastAt: "2026-12-09T05:24:00.000Z",
    errorsLastAt: "2026-12-09T05:10:00.000Z",
  },
};

describe("Frontend formatting helpers & component SSR smoke coverage", () => {
  it("formats byte sizes, durations & timestamps safely", () => {
    expect(formatBytes(null)).toBe("--");
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1024 * 1024)).toBe("1.0 MB");
    expect(formatDuration(null)).toBe("--");
    expect(formatDuration(3665)).toBe("1h 1m");
    expect(formatUnixTs(null)).toBe("Never");
    expect(formatIsoTime(null)).toBe("--");
  });

  it("renders App shell & all 6 operational module components cleanly", () => {
    const appHtml = renderToStaticMarkup(createElement(App));
    expect(appHtml).toContain("1HandIndia DevOps &amp; Security Console");
    expect(appHtml).toContain("Health Matrix");
    expect(appHtml).toContain("Error Tracker");
    expect(appHtml).toContain("R2 Backups");
    expect(appHtml).toContain("Security &amp; CSF");
    expect(appHtml).toContain("Containers &amp; Tools");
    expect(appHtml).toContain("Live Logs");
    expect(appHtml).toContain("Private APIs");

    const overviewHtml = renderToStaticMarkup(
      createElement(OverviewTab, { snapshot: SAMPLE_SNAPSHOT, isStale: true }),
    );
    expect(overviewHtml).toContain("Public Storefront (1handindia.com)");
    expect(overviewHtml).toContain("Persistent Error Store");
    expect(overviewHtml).toContain("Database pool exhausted");
    expect(overviewHtml).toContain("slot:green");
    expect(overviewHtml).toContain("(stale)");

    const errorTrackerHtml = renderToStaticMarkup(
      createElement(ErrorTrackerTab, {
        summary: SAMPLE_SNAPSHOT.errorsSummary,
        recentErrors: SAMPLE_SNAPSHOT.recentErrors,
        onConfirm: () => undefined,
        onToast: () => undefined,
        onRefreshState: () => undefined,
      }),
    );
    expect(errorTrackerHtml).toContain("InternalServerErrorException");
    expect(errorTrackerHtml).toContain("Stack Trace Preview");
    expect(errorTrackerHtml).toContain("INGEST: LOKI");

    const backupsHtml = renderToStaticMarkup(
      createElement(BackupsTab, {
        backups: SAMPLE_SNAPSHOT.backups,
        onConfirm: () => undefined,
        onToast: () => undefined,
        onRefreshState: () => undefined,
      }),
    );
    expect(backupsHtml).toContain("84def3c5");
    expect(backupsHtml).toContain("SHA256 OK");
    expect(backupsHtml).toContain("Production Restore Guard");

    const securityHtml = renderToStaticMarkup(
      createElement(SecurityTab, {
        security: SAMPLE_SNAPSHOT.security,
        onConfirm: () => undefined,
        onToast: () => undefined,
        onRefreshState: () => undefined,
      }),
    );
    expect(securityHtml).toContain("198.51.100.99");
    expect(securityHtml).toContain("Block Public IP / CIDR in CSF");

    const containersHtml = renderToStaticMarkup(
      createElement(ContainersTab, {
        containers: SAMPLE_SNAPSHOT.containers,
        probes: SAMPLE_SNAPSHOT.probes,
        onConfirm: () => undefined,
        onToast: () => undefined,
        onRefreshState: () => undefined,
        onInspectLogs: () => undefined,
      }),
    );
    expect(containersHtml).toContain("indihub-api-green");
    expect(containersHtml).toContain("https://grafana.1handindia.com");

    const logsHtml = renderToStaticMarkup(
      createElement(LogsTab, { containers: SAMPLE_SNAPSHOT.containers, initialContainer: "all" }),
    );
    expect(logsHtml).toContain("SOURCE: LOKI");

    const apiHtml = renderToStaticMarkup(
      createElement(ApiExplorerTab, { onToast: () => undefined }),
    );
    expect(apiHtml).toContain("Private API Contract Catalog");

    const modalHtml = renderToStaticMarkup(
      createElement(ConfirmModal, {
        state: {
          title: "Restart indihub-api-green?",
          actionLabel: "Docker Restart",
          target: "indihub-api-green",
          description: "Test description",
          confirmLabel: "Restart",
          onConfirm: () => undefined,
        },
        busy: false,
        onClose: () => undefined,
        onExecute: () => undefined,
      }),
    );
    expect(modalHtml).toContain("Docker Restart");
    expect(modalHtml).toContain("indihub-api-green");

    const paletteHtml = renderToStaticMarkup(
      createElement(CommandPalette, {
        open: true,
        actions: [
          {
            id: "1",
            label: "Open Health Matrix",
            hint: "Overview",
            section: "Navigate",
            run: () => undefined,
          },
        ],
        onClose: () => undefined,
      }),
    );
    expect(paletteHtml).toContain("Open Health Matrix");
  });
});
