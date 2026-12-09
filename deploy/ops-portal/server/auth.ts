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

const MAX_CLOCK_SKEW_SEC = 30;
const MAX_TOKEN_LIFETIME_SEC = 86_400 * 30;

function decodeBase64Url(str: string): Buffer {
  const norm = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = norm.length % 4 === 0 ? "" : "=".repeat(4 - (norm.length % 4));
  return Buffer.from(norm + pad, "base64");
}

export function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const rawV = part.slice(idx + 1).trim();
    try {
      out[k] = decodeURIComponent(rawV);
    } catch {
      out[k] = rawV;
    }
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
): { email: string; aud: string[]; iat: number; exp: number } {
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((p) => !p)) {
    throw new Error("Malformed JWT");
  }
  const [headerB64, payloadB64, sigB64] = parts;
  let header: { alg?: unknown; typ?: unknown; kid?: unknown };
  try {
    header = JSON.parse(decodeBase64Url(headerB64).toString("utf8")) as {
      alg?: unknown;
      typ?: unknown;
      kid?: unknown;
    };
  } catch {
    throw new Error("Malformed JWT header");
  }

  if (header.alg !== "RS256") {
    throw new Error(`Unsupported JWT alg: ${String(header.alg ?? "none")}`);
  }
  if (header.typ !== undefined && String(header.typ).toUpperCase() !== "JWT") {
    throw new Error(`Unsupported JWT typ: ${String(header.typ)}`);
  }
  if (typeof header.kid !== "string" || !header.kid.trim()) {
    throw new Error("JWT missing key id (kid)");
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, "utf8");
  const signature = decodeBase64Url(sigB64);
  const valid = crypto.verify("RSA-SHA256", signingInput, publicKey, signature);
  if (!valid) {
    throw new Error("Invalid JWT signature");
  }

  let payload: {
    iss?: unknown;
    aud?: unknown;
    exp?: unknown;
    iat?: unknown;
    nbf?: unknown;
    email?: unknown;
  };
  try {
    payload = JSON.parse(decodeBase64Url(payloadB64).toString("utf8")) as typeof payload;
  } catch {
    throw new Error("Malformed JWT payload");
  }

  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    throw new Error("JWT missing valid expiration (exp)");
  }
  if (payload.exp <= nowSec) {
    throw new Error("JWT expired");
  }

  if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat)) {
    throw new Error("JWT missing valid issued-at (iat)");
  }
  if (payload.iat > nowSec + MAX_CLOCK_SKEW_SEC) {
    throw new Error("JWT issued in the future (iat)");
  }
  if (payload.iat > payload.exp || payload.exp - payload.iat > MAX_TOKEN_LIFETIME_SEC) {
    throw new Error("JWT validity window rejected");
  }

  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf)) {
      throw new Error("JWT invalid not-before (nbf)");
    }
    if (payload.nbf > nowSec + MAX_CLOCK_SKEW_SEC) {
      throw new Error("JWT not yet valid");
    }
  }

  const normalizedTeam = config.teamDomain.replace(/\/$/, "");
  if (typeof payload.iss !== "string" || payload.iss.replace(/\/$/, "") !== normalizedTeam) {
    throw new Error("JWT issuer mismatch");
  }

  const audList = Array.isArray(payload.aud)
    ? payload.aud.filter((a): a is string => typeof a === "string")
    : typeof payload.aud === "string"
      ? [payload.aud]
      : [];
  if (!config.audTag || !audList.includes(config.audTag)) {
    throw new Error("JWT audience mismatch");
  }

  const email = typeof payload.email === "string" ? payload.email.toLowerCase().trim() : "";
  if (!email || !config.allowedEmails.has(email)) {
    throw new Error("Email not authorized for Ops Portal");
  }
  return { email, aud: audList, iat: payload.iat, exp: payload.exp };
}

export async function verifyAccessRequest(
  req: http.IncomingMessage,
  config: AccessAuthConfig,
): Promise<{ ok: true; email: string } | { ok: false; status: number; error: string }> {
  if (config.bypassForDev) {
    if (process.env.NODE_ENV === "production") {
      return { ok: false, status: 500, error: "Auth bypass cannot be enabled in production" };
    }
    return { ok: true, email: Array.from(config.allowedEmails)[0] ?? "dev@1handindia.com" };
  }

  if (!config.teamDomain || !config.audTag || config.allowedEmails.size === 0) {
    return { ok: false, status: 500, error: "Access auth configuration incomplete" };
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
    const parsedHeader = JSON.parse(decodeBase64Url(headerPart).toString("utf8")) as { kid?: unknown };
    kid = typeof parsedHeader.kid === "string" ? parsedHeader.kid.trim() : "";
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

    const headerIdentity = req.headers["cf-access-authenticated-user-email"];
    if (typeof headerIdentity === "string" && headerIdentity.trim()) {
      if (headerIdentity.trim().toLowerCase() !== verified.email) {
        return { ok: false, status: 403, error: "Cloudflare Access identity header mismatch" };
      }
    }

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
  if (config.bypassForDev) {
    return process.env.NODE_ENV !== "production";
  }

  const fetchSite = req.headers["sec-fetch-site"];
  if (typeof fetchSite === "string") {
    const site = fetchSite.toLowerCase().trim();
    if (site === "cross-site") {
      return false;
    }
  }

  let expectedOriginNormalized: string;
  try {
    expectedOriginNormalized = new URL(config.expectedOrigin).origin;
  } catch {
    return false;
  }

  const origin = req.headers.origin;
  if (typeof origin === "string") {
    try {
      return new URL(origin).origin === expectedOriginNormalized;
    } catch {
      return false;
    }
  }

  const referer = req.headers.referer;
  if (typeof referer === "string") {
    try {
      return new URL(referer).origin === expectedOriginNormalized;
    } catch {
      return false;
    }
  }

  return false;
}
