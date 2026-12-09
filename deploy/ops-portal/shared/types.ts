export type HealthStatus = "up" | "degraded" | "down" | "unknown";

export interface ProbeItem {
  id: string;
  label: string;
  category: "public" | "internal" | "datastore" | "ops";
  target: string;
  status: HealthStatus;
  httpStatus: number | null;
  latencyMs: number;
  sslDaysRemaining: number | null;
  sslValidTo: string | null;
  detail: string;
  checkedAt: string;
}

export interface HostMetrics {
  hostname: string;
  uptimeSeconds: number;
  load1m: number;
  load5m: number;
  load15m: number;
  cpuCores: number;
  memTotalBytes: number;
  memAvailableBytes: number;
  memUsedPercent: number;
  diskTotalBytes: number;
  diskUsedBytes: number;
  diskFreeBytes: number;
  diskUsedPercent: number;
}

export interface ContainerItem {
  id: string;
  name: string;
  image: string;
  state: string;
  statusText: string;
  health: string;
  project: string;
  service: string;
  createdAt: number;
  restartAllowed: boolean;
}

export interface SystemdUnitItem {
  name: string;
  activeState: string;
  subState: string;
  nextElapse: string | null;
  lastTrigger: string | null;
}

export interface AlertRuleItem {
  name: string;
  state: string;
  health: string;
  severity: string;
  summary: string;
  source: "prometheus" | "unavailable";
}

export interface R2SnapshotItem {
  id: string;
  shortId: string;
  time: string;
  hostname: string;
  tags: string[];
  paths: string[];
}

export interface LocalBackupItem {
  stamp: string;
  sizeBytes: number;
  files: string[];
  checksumValid?: boolean | null;
}

export interface BackupMetricsState {
  lastStatus: number | null;
  lastAttemptTs: number | null;
  lastSuccessTs: number | null;
  durationSec: number | null;
  localBytes: number | null;
  r2Configured: boolean;
  r2SnapshotCount: number;
  restoreTestLastStatus: number | null;
  restoreTestLastSuccessTs: number | null;
  restoreTestDurationSec: number | null;
  restoreTestTablesProd: number | null;
  restoreTestTablesStaging: number | null;
  restoreTestUsersProd: number | null;
  restoreTestUsersStaging: number | null;
}

export interface BackupState {
  metrics: BackupMetricsState;
  r2Snapshots: R2SnapshotItem[];
  r2LastSyncedAt: string | null;
  r2SyncError: string | null;
  r2RestoreSizeBytes?: number | null;
  r2FileCount?: number | null;
  localBackups: LocalBackupItem[];
  backupLogTail: string[];
  restoreLogTail: string[];
  activeJob: {
    type: "backup" | "restore-test";
    startedAt: string;
    actor: string;
  } | null;
}

export interface ListeningPortItem {
  proto: string;
  localAddr: string;
  port: number;
  process: string;
  exposure: "public" | "loopback";
}

export interface CsfDenyItem {
  ip: string;
  comment: string;
}

export interface SshFailureSummary {
  recentFailures24h: number;
  topOffenders: Array<{ ip: string; count: number }>;
  recentLines: string[];
}

export interface SecurityState {
  collectedAt: string | null;
  error: string | null;
  csfDenyList: CsfDenyItem[];
  lfdRecentBlocks: string[];
  sshFailures: SshFailureSummary;
  listeningPorts: ListeningPortItem[];
  tlsCerts: Array<{ name: string; expiresAt: string; daysRemaining: number }>;
  aptSecurityUpdatesCount: number;
  aptSecurityPackages: string[];
}

export interface AuditEntry {
  seq?: number;
  timestamp: string;
  actor: string;
  action: string;
  target: string;
  ok: boolean;
  detail: string;
  prevHash?: string;
  hash?: string;
}

export interface AuditIntegrityState {
  status: "ok" | "degraded" | "tampered";
  totalRecords: number;
  verifiedChainRecords: number;
  corruptedLines: number;
  chainValid: boolean;
  lastHash: string | null;
}

export interface OpenApiEndpointItem {
  method: string;
  path: string;
  tag: string;
  summary: string;
  secured: boolean;
  parameters: Array<{ name: string; in: string; required: boolean }>;
}

export interface PortalSnapshot {
  eventId: number;
  generatedAt: string;
  userEmail: string;
  activeSlot: "blue" | "green" | "unknown";
  overallStatus: HealthStatus;
  host: HostMetrics | null;
  probes: ProbeItem[];
  containers: ContainerItem[];
  systemdUnits: SystemdUnitItem[];
  alerts: {
    sourceStatus: "ok" | "unavailable";
    error: string | null;
    items: AlertRuleItem[];
  };
  backups: BackupState;
  security: SecurityState;
  auditLog: AuditEntry[];
  auditIntegrity: AuditIntegrityState;
  syncStatus: {
    probesLastAt: string | null;
    securityLastAt: string | null;
    r2LastAt: string | null;
  };
}
