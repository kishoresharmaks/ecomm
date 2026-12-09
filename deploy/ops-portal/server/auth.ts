import crypto from "node:crypto";
import type http from "node:http";

export interface AccessAuthConfig {
  teamDomain: string;
  audTag: string;
  allowedEmails: Set<string>;
  expectedOrigin: string;
  bypassForDev: boolean;
}

interface CfJwk {
  kid: string;
  kty: string;
  n: string;
  e: string;
  alg?: string;
  use?: string;
}

interface JwksCache {
  fetchedAt: number;
  keys: Map<string, crypto.KeyObject>;
}

const jwksCache: JwksCache = {
  fetchedAt: 0,
  keys: new Map(),
};

function decodeBase64Url(str: string): Buffer {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, "base64");
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

async function fetchJwksKeys(teamDomain: string, force = false): Promise<Map<string, crypto.KeyObject>> {
  const now = Date.now();
  if (!force && jwksCache.keys.size > 0 && now - jwksCache.fetchedAt < 300_000) {
    return jwksCache.keys;
  }
  const url = `${teamDomain.replace(/\/$/, "")}/cdn-cgi/access/certs`;
  const resp = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!resp.ok) {
    throw new Error(`Cloudflare Access certs fetch failed (${resp.status})`);
  }
  const body = (await resp.json()) as { keys?: CfJwk[] };
  const next = new Map<string, crypto.KeyObject>();
  for (const jwk of body.keys ?? []) {
    if (jwk.kty === "RSA" && jwk.kid) {
      next.set(
        jwk.kid,
        crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: "jwk" }),
      );
    }
  }
  jwksCache.keys = next;
  jwksCache.fetchedAt = now;
  return next;
}

export function verifySignedJwtWithKey(
  token: string,
  publicKey: crypto.KeyObject,
  config: AccessAuthConfig,
  nowSec = Math.floor(Date.now() / 1000),
): { email: string; aud: string[] } {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed JWT");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(decodeBase64Url(headerB64).toString("utf8")) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== "RS256") {
    throw new Error(`Unsupported JWT alg: ${header.alg ?? "none"}`);
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signature = decodeBase64Url(sigB64);
  const valid = crypto.verify("RSA-SHA256", signingInput, publicKey, signature);
  if (!valid) {
    throw new Error("Invalid JWT signature");
  }

  const payload = JSON.parse(decodeBase64Url(payloadB64).toString("utf8")) as {
    iss?: string;
    aud?: string | string[];
    exp?: number;
    nbf?: number;
    email?: string;
  };

  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error("JWT expired");
  }
  if (payload.nbf && payload.nbf > nowSec + 30) {
    throw new Error("JWT not yet valid");
  }
  const normalizedTeam = config.teamDomain.replace(/\/$/, "");
  if (payload.iss?.replace(/\/$/, "") !== normalizedTeam) {
    throw new Error("JWT issuer mismatch");
  }
  const audList = Array.isArray(payload.aud)
    ? payload.aud
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  if (!audList.includes(config.audTag)) {
    throw new Error("JWT audience mismatch");
  }
  const email = (payload.email ?? "").toLowerCase().trim();
  if (!email || !config.allowedEmails.has(email)) {
    throw new Error("Email not authorized for Ops Portal");
  }
  return { email, aud: audList };
}

export async function verifyAccessRequest(
  req: http.IncomingMessage,
  config: AccessAuthConfig,
): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
  if (config.bypassForDev) {
    return { ok: true, email: Array.from(config.allowedEmails)[0] ?? "dev@1handindia.com" };
  }

  const headerJwt = req.headers["cf-access-jwt-assertion"];
  const cookies = parseCookies(req.headers.cookie);
  const token =
    (typeof headerJwt === "string" ? headerJwt.trim() : "") ||
    cookies.CF_Authorization ||
    "";

  if (!token) {
    return { ok: false, status: 401, error: "Missing Cloudflare Access JWT assertion" };
  }

  let kid = "";
  try {
    const headerPart = token.split(".")[0];
    const parsedHeader = JSON.parse(decodeBase64Url(headerPart).toString("utf8")) as { kid?: string };
    kid = parsedHeader.kid ?? "";
  } catch {
    return { ok: false, status: 401, error: "Invalid JWT header" };
  }

  if (!kid) {
    return { ok: false, status: 401, error: "JWT missing key id (kid)" };
  }

  try {
    let keys = await fetchJwksKeys(config.teamDomain, false);
    let key = keys.get(kid);
    if (!key) {
      keys = await fetchJwksKeys(config.teamDomain, true);
      key = keys.get(kid);
    }
    if (!key) {
      return { ok: false, status: 401, error: "Unknown Cloudflare Access signing key" };
    }
    const verified = verifySignedJwtWithKey(token, key, config);
    return { ok: true, email: verified.email };
  } catch (err) {
    return {
      ok: false,
      status: 403,
      error: err instanceof Error ? err.message : "Cloudflare Access token rejected",
    };
  }
}

export function verifyMutationOrigin(req: http.IncomingMessage, config: AccessAuthConfig): boolean {
  if (config.bypassForDev) return true;
  const fetchSite = req.headers["sec-fetch-site"];
  if (typeof fetchSite === "string" && fetchSite.toLowerCase() === "cross-site") {
    return false;
  }
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  if (typeof origin === "string" && origin === config.expectedOrigin) {
    return true;
  }
  if (!origin && typeof referer === "string" && referer.startsWith(`${config.expectedOrigin}/`)) {
    return true;
  }
  return false;
}
