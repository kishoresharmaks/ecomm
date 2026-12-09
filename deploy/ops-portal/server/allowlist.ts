import net from "node:net";
import type {
  CsfDenyItem,
  ListeningPortItem,
  OpenApiEndpointItem,
  SshFailureSummary,
} from "../shared/types.js";

const ALLOWED_CONTAINER_RE =
  /^(indihub-(api|web)-(blue|green)|indihub-(worker|grafana|prometheus|loki|promtail|cadvisor|node-exporter|redis-exporter|postgres-exporter|blackbox-exporter)|portainer)$/;

const SNAPSHOT_ID_RE = /^([a-f0-9]{8,64}|latest)$/;

export function redactSecrets(input: string): string {
  if (!input) return "";
  return input
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, "Bearer [REDACTED]")
    .replace(/\bBasic\s+[A-Za-z0-9+/=]{6,}/gi, "Basic [REDACTED]")
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{6,}\b/g, "[REDACTED_JWT]")
    .replace(
      /\b(RESTIC_PASSWORD|AWS_ACCESS_KEY_ID|AWS_SECRET_ACCESS_KEY|REDIS_PASSWORD|DATABASE_URL|POSTGRES_PASSWORD|API_KEY|SECRET_KEY|PASSWORD|ACCESS_TOKEN)=([^\s"']+|"[^"]*"|'[^']*')/gi,
      "$1=[REDACTED]",
    );
}

export function sanitizeSingleLineText(input: string, maxLen = 200): string {
  return redactSecrets(input)
    .replace(/[\r\n\t\0]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function validateContainerName(name: string): string | null {
  const clean = name.trim();
  return ALLOWED_CONTAINER_RE.test(clean) ? clean : null;
}

export function validateSnapshotId(id: string): string | null {
  const clean = id.trim();
  return SNAPSHOT_ID_RE.test(clean) ? clean : null;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // RFC 6598 CGNAT
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateOrReservedIpv6(ip: string): boolean {
  const low = ip.toLowerCase();
  return (
    low === "::" ||
    low === "::1" ||
    low.startsWith("::ffff:") ||
    low.startsWith("fe80:") ||
    low.startsWith("fc") ||
    low.startsWith("fd") ||
    low.startsWith("ff")
  );
}

export function validateBlockIp(raw: string): { ok: true; ip: string } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 50 || /[\s\0]/.test(trimmed)) {
    return { ok: false, reason: "Invalid IP or CIDR format." };
  }
  const slashParts = trimmed.split("/");
  if (slashParts.length > 2) {
    return { ok: false, reason: "Malformed CIDR syntax." };
  }
  const [addr, maskStr] = slashParts;
  if (slashParts.length === 2) {
    if (!/^\d+$/.test(maskStr)) {
      return { ok: false, reason: "CIDR prefix must be numeric." };
    }
    const mask = Number(maskStr);
    if (!Number.isInteger(mask) || mask < 8) {
      return { ok: false, reason: "CIDR prefix must be /8 or narrower." };
    }
  }
  const ver = net.isIP(addr);
  if (ver === 0) {
    return { ok: false, reason: "Invalid IPv4 or IPv6 address." };
  }
  if (ver === 4) {
    if (slashParts.length === 2 && Number(maskStr) > 32) {
      return { ok: false, reason: "Invalid IPv4 CIDR prefix." };
    }
    if (isPrivateOrReservedIpv4(addr)) {
      return { ok: false, reason: "Cannot block loopback, private, or reserved IPv4 addresses." };
    }
  } else {
    if (slashParts.length === 2 && Number(maskStr) > 128) {
      return { ok: false, reason: "Invalid IPv6 CIDR prefix." };
    }
    if (isPrivateOrReservedIpv6(addr)) {
      return { ok: false, reason: "Cannot block loopback, link-local, or private IPv6 addresses." };
    }
  }
  return { ok: true, ip: trimmed };
}

export function validateUnblockIp(raw: string): { ok: true; ip: string } | { ok: false; reason: string } {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 50 || /[\s\0]/.test(trimmed)) {
    return { ok: false, reason: "Invalid IP or CIDR format." };
  }
  const slashParts = trimmed.split("/");
  if (slashParts.length > 2) {
    return { ok: false, reason: "Malformed CIDR syntax." };
  }
  const [addr, maskStr] = slashParts;
  const ver = net.isIP(addr);
  if (ver === 0) {
    return { ok: false, reason: "Invalid IPv4 or IPv6 address." };
  }
  if (slashParts.length === 2) {
    if (!/^\d+$/.test(maskStr)) {
      return { ok: false, reason: "CIDR prefix must be numeric." };
    }
    const mask = Number(maskStr);
    const maxPrefix = ver === 4 ? 32 : 128;
    if (!Number.isInteger(mask) || mask < 1 || mask > maxPrefix) {
      return { ok: false, reason: `Invalid CIDR prefix range (1-${maxPrefix}).` };
    }
  }
  return { ok: true, ip: trimmed };
}

export function parsePromTextfile(content: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = line.match(
      /^([a-zA-Z_:][a-zA-Z0-9_:]*(?:\{[^}]*\})?)\s+([-+]?[0-9]*\.?[0-9]+(?:[eE][-+]?[0-9]+)?)$/,
    );
    if (!match) continue;
    const num = Number(match[2]);
    if (Number.isFinite(num)) {
      result[match[1]] = num;
    }
  }
  return result;
}

export function parseCsfDeny(content: string): CsfDenyItem[] {
  const items: CsfDenyItem[] = [];
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const hashIdx = line.indexOf("#");
    const ipPart = (hashIdx >= 0 ? line.slice(0, hashIdx) : line).trim();
    const comment = (hashIdx >= 0 ? line.slice(hashIdx + 1) : "").trim();
    if (ipPart) {
      items.push({ ip: ipPart, comment: redactSecrets(comment) });
    }
  }
  return items;
}

export function parseAuthLog(lines: string[]): SshFailureSummary {
  const counts = new Map<string, number>();
  const matched: string[] = [];
  for (const line of lines) {
    if (!/(Failed password|Invalid user|authentication failure|Connection closed by authenticating user)/i.test(line)) {
      continue;
    }
    matched.push(redactSecrets(line));
    const ipMatch = line.match(/\b((?:\d{1,3}\.){3}\d{1,3})\b/);
    if (ipMatch) {
      const ip = ipMatch[1];
      counts.set(ip, (counts.get(ip) ?? 0) + 1);
    }
  }
  const topOffenders = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([ip, count]) => ({ ip, count }));

  return {
    recentFailures24h: matched.length,
    topOffenders,
    recentLines: matched.slice(-30).reverse(),
  };
}

export function parseLfdLog(lines: string[]): string[] {
  return lines
    .filter((l) => /\*(Blocked|Port Scan|SSH login|Distributed|Temporary Block)/i.test(l) || /lfd\[\d+\]:/i.test(l))
    .slice(-40)
    .reverse()
    .map((l) => redactSecrets(l));
}

export function parseSsPorts(output: string): ListeningPortItem[] {
  const seen = new Set<string>();
  const items: ListeningPortItem[] = [];
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("State") || line.startsWith("Netid")) continue;
    const cols = line.split(/\s+/);
    if (cols.length < 4) continue;
    const addrCol = cols[3];
    const lastColon = addrCol.lastIndexOf(":");
    if (lastColon === -1) continue;
    const localAddr = addrCol.slice(0, lastColon);
    const port = Number(addrCol.slice(lastColon + 1));
    if (!Number.isInteger(port) || port <= 0) continue;
    const procMatch = line.match(/users:\(\("([^"]+)"/);
    const processName = procMatch ? procMatch[1] : "system";
    const isLoopback =
      localAddr === "127.0.0.1" ||
      localAddr === "127.0.0.53%lo" ||
      localAddr === "127.0.0.54" ||
      localAddr === "::1" ||
      localAddr === "[::1]";
    const key = `${localAddr}:${port}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({
      proto: cols[0] || "tcp",
      localAddr,
      port,
      process: processName,
      exposure: isLoopback ? "loopback" : "public",
    });
  }
  return items.sort((a, b) => a.port - b.port);
}

export function parseOpenApiSpec(rawJson: string): OpenApiEndpointItem[] {
  const doc = JSON.parse(rawJson) as {
    paths?: Record<
      string,
      Record<
        string,
        {
          tags?: string[];
          summary?: string;
          security?: unknown[];
          parameters?: Array<{ name: string; in: string; required?: boolean }>;
        }
      >
    >;
  };
  const items: OpenApiEndpointItem[] = [];
  const methods = new Set(["get", "post", "put", "patch", "delete"]);
  for (const [routePath, ops] of Object.entries(doc.paths ?? {})) {
    for (const [method, op] of Object.entries(ops ?? {})) {
      if (!methods.has(method.toLowerCase()) || !op) continue;
      items.push({
        method: method.toUpperCase(),
        path: routePath,
        tag: op.tags?.[0] ?? "General",
        summary: op.summary ?? "",
        secured: Array.isArray(op.security) ? op.security.length > 0 : false,
        parameters: (op.parameters ?? []).map((p) => ({
          name: p.name,
          in: p.in,
          required: Boolean(p.required),
        })),
      });
    }
  }
  return items.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
