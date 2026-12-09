import crypto from "node:crypto";
import type http from "node:http";
import { describe, expect, it } from "vitest";
import {
  parseAuthLog,
  parseCsfDeny,
  parseOpenApiSpec,
  parsePromTextfile,
  parseSsPorts,
  redactSecrets,
  validateBlockIp,
  validateContainerName,
  validateSnapshotId,
  validateUnblockIp,
} from "./allowlist.js";
import {
  parseCookies,
  verifyAccessRequest,
  verifyMutationOrigin,
  verifySignedJwtWithKey,
  type AccessAuthConfig,
} from "./auth.js";

function b64url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function makeSignedJwt(
  payload: Record<string, unknown>,
  privateKey: crypto.KeyObject,
  headerOverrides: Record<string, unknown> = {},
): string {
  const header = b64url(
    JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-kid", ...headerOverrides }),
  );
  const body = b64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(data), privateKey);
  return `${data}.${b64url(sig)}`;
}

describe("Cloudflare Access JWT, identity header & CSRF origin guards", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const otherPair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cfg: AccessAuthConfig = {
    teamDomain: "https://proud-band-92d7.cloudflareaccess.com",
    audTag: "aud-dev-prod-123",
    allowedEmails: new Set(["vsgroupstn@gmail.com", "krishkishoreks@gmail.com"]),
    expectedOrigin: "https://dev-prod.1handindia.com",
    bypassForDev: false,
  };

  it("accepts a valid RS256 Access token with iat, exp, iss, aud & allowlisted email", () => {
    const now = 1_800_000_000;
    const token = makeSignedJwt(
      {
        iss: cfg.teamDomain,
        aud: [cfg.audTag],
        email: "KRISHKISHOREKS@gmail.com",
        iat: now - 60,
        nbf: now - 30,
        exp: now + 300,
      },
      privateKey,
    );
    const verified = verifySignedJwtWithKey(token, publicKey, cfg, now);
    expect(verified.email).toBe("krishkishoreks@gmail.com");
  });

  it("rejects wrong signature, wrong alg, missing kid, missing/future iat, expired, wrong iss/aud & unauthorized email", () => {
    const now = 1_800_000_000;
    const base = {
      iss: cfg.teamDomain,
      aud: [cfg.audTag],
      email: "vsgroupstn@gmail.com",
      iat: now - 60,
      exp: now + 300,
    };

    const wrongSig = makeSignedJwt(base, otherPair.privateKey);
    expect(() => verifySignedJwtWithKey(wrongSig, publicKey, cfg, now)).toThrow(/signature/i);

    const noneAlg = makeSignedJwt(base, privateKey, { alg: "none" });
    expect(() => verifySignedJwtWithKey(noneAlg, publicKey, cfg, now)).toThrow(/Unsupported JWT alg/i);

    const missingKid = makeSignedJwt(base, privateKey, { kid: "" });
    expect(() => verifySignedJwtWithKey(missingKid, publicKey, cfg, now)).toThrow(/kid/i);

    const missingIat = makeSignedJwt({ iss: cfg.teamDomain, aud: [cfg.audTag], email: "vsgroupstn@gmail.com", exp: now + 300 }, privateKey);
    expect(() => verifySignedJwtWithKey(missingIat, publicKey, cfg, now)).toThrow(/iat/i);

    const futureIat = makeSignedJwt({ ...base, iat: now + 120 }, privateKey);
    expect(() => verifySignedJwtWithKey(futureIat, publicKey, cfg, now)).toThrow(/future/i);

    const expired = makeSignedJwt({ ...base, exp: now - 5 }, privateKey);
    expect(() => verifySignedJwtWithKey(expired, publicKey, cfg, now)).toThrow(/expired/i);

    const wrongIss = makeSignedJwt({ ...base, iss: "https://attacker.cloudflareaccess.com" }, privateKey);
    expect(() => verifySignedJwtWithKey(wrongIss, publicKey, cfg, now)).toThrow(/issuer/i);

    const wrongAud = makeSignedJwt({ ...base, aud: ["wrong-aud"] }, privateKey);
    expect(() => verifySignedJwtWithKey(wrongAud, publicKey, cfg, now)).toThrow(/audience/i);

    const outsider = makeSignedJwt({ ...base, email: "attacker@evil.com" }, privateKey);
    expect(() => verifySignedJwtWithKey(outsider, publicKey, cfg, now)).toThrow(/not authorized/i);

    expect(() => verifySignedJwtWithKey("not.a.valid.jwt", publicKey, cfg, now)).toThrow(/Malformed JWT/i);
  });

  it("handles malformed cookies without throwing URIError & blocks dev bypass in production", async () => {
    const cookies = parseCookies("CF_Authorization=abc; broken=%E0%A4%A; foo=bar");
    expect(cookies.CF_Authorization).toBe("abc");
    expect(cookies.broken).toBe("%E0%A4%A");

    const origEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      const fakeReq = { headers: {} } as unknown as http.IncomingMessage;
      const res = await verifyAccessRequest(fakeReq, { ...cfg, bypassForDev: true });
      expect(res.ok).toBe(false);
    } finally {
      process.env.NODE_ENV = origEnv;
    }
  });

  it("verifies CSRF Origin / canonical Referer / Sec-Fetch-Site on POST requests", () => {
    const goodOrigin = {
      headers: {
        origin: "https://dev-prod.1handindia.com",
        "sec-fetch-site": "same-origin",
      },
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(goodOrigin, cfg)).toBe(true);

    const goodReferer = {
      headers: {
        referer: "https://dev-prod.1handindia.com/?tab=backups",
        "sec-fetch-site": "same-origin",
      },
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(goodReferer, cfg)).toBe(true);

    const prefixSpoofReferer = {
      headers: {
        referer: "https://dev-prod.1handindia.com.evil.example/attack",
      },
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(prefixSpoofReferer, cfg)).toBe(false);

    const evilOriginReq = {
      headers: {
        origin: "https://evil.example",
        "sec-fetch-site": "cross-site",
      },
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(evilOriginReq, cfg)).toBe(false);

    const crossSiteFetch = {
      headers: {
        origin: "https://dev-prod.1handindia.com",
        "sec-fetch-site": "cross-site",
      },
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(crossSiteFetch, cfg)).toBe(false);

    const noOriginOrReferer = {
      headers: {},
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(noOriginOrReferer, cfg)).toBe(false);
  });
});

describe("Strict ops allowlists, IP/CIDR validation & secret redaction", () => {
  it("allows only known indihub/portainer containers for restart & logs", () => {
    expect(validateContainerName("indihub-api-blue")).toBe("indihub-api-blue");
    expect(validateContainerName("indihub-grafana")).toBe("indihub-grafana");
    expect(validateContainerName("portainer")).toBe("portainer");
    expect(validateContainerName("postgres")).toBeNull();
    expect(validateContainerName("indihub-redis")).toBeNull();
    expect(validateContainerName("indihub-api-blue; rm -rf /")).toBeNull();
  });

  it("validates restic snapshot IDs strictly & blocks path traversal/injection", () => {
    expect(validateSnapshotId("84def3c5")).toBe("84def3c5");
    expect(validateSnapshotId("latest")).toBe("latest");
    expect(validateSnapshotId("../etc/passwd")).toBeNull();
    expect(validateSnapshotId("84def3c5 && whoami")).toBeNull();
    expect(validateSnapshotId("SHORT")).toBeNull();
  });

  it("blocks private/loopback/CGNAT/reserved/malformed IPs on csf block and validates unblock CIDRs", () => {
    expect(validateBlockIp("127.0.0.1").ok).toBe(false);
    expect(validateBlockIp("10.0.2.15").ok).toBe(false);
    expect(validateBlockIp("100.64.0.1").ok).toBe(false);
    expect(validateBlockIp("172.17.0.2").ok).toBe(false);
    expect(validateBlockIp("192.168.1.1").ok).toBe(false);
    expect(validateBlockIp("::1").ok).toBe(false);
    expect(validateBlockIp("::ffff:127.0.0.1").ok).toBe(false);
    expect(validateBlockIp("203.0.113.1/24/extra").ok).toBe(false);
    expect(validateBlockIp("203.0.113.1/abc").ok).toBe(false);
    expect(validateBlockIp("203.0.113.0/4").ok).toBe(false);
    expect(validateBlockIp("203.0.113.42/24")).toEqual({ ok: true, ip: "203.0.113.42/24" });
    expect(validateBlockIp("198.51.100.7")).toEqual({ ok: true, ip: "198.51.100.7" });

    expect(validateUnblockIp("198.51.100.7").ok).toBe(true);
    expect(validateUnblockIp("198.51.100.0/24").ok).toBe(true);
    expect(validateUnblockIp("198.51.100.7/999").ok).toBe(false);
    expect(validateUnblockIp("198.51.100.7/24;ls").ok).toBe(false);
  });

  it("redacts Bearer tokens, JWTs & credential env vars from log/audit strings", () => {
    const dirty =
      "Authorization: Bearer supersecret12345 token=eyJhbGciOiJSUzI1NiJ9.eyJlbWFpbCI6InRlc3QifQ.sig123456 RESTIC_PASSWORD=mysecretpw AWS_SECRET_ACCESS_KEY=key123";
    const cleaned = redactSecrets(dirty);
    expect(cleaned).not.toContain("supersecret12345");
    expect(cleaned).not.toContain("sig123456");
    expect(cleaned).not.toContain("mysecretpw");
    expect(cleaned).not.toContain("key123");
    expect(cleaned).toContain("Bearer [REDACTED]");
    expect(cleaned).toContain("[REDACTED_JWT]");
    expect(cleaned).toContain("RESTIC_PASSWORD=[REDACTED]");
  });
});

describe("Telemetry parsers", () => {
  it("parses Prometheus textfile metrics with labels", () => {
    const parsed = parsePromTextfile(
      [
        "# HELP indihub_backup_last_status 1 if ok",
        "indihub_backup_last_status 1",
        'indihub_restore_test_table_count{db="indihub"} 212',
      ].join("\n"),
    );
    expect(parsed["indihub_backup_last_status"]).toBe(1);
    expect(parsed['indihub_restore_test_table_count{db="indihub"}']).toBe(212);
  });

  it("parses csf.deny, auth.log, ss listening ports, and OpenAPI JSON", () => {
    expect(parseCsfDeny("# comment\n203.0.113.10 # port scan\n")).toEqual([
      { ip: "203.0.113.10", comment: "port scan" },
    ]);

    const ssh = parseAuthLog([
      "Failed password for invalid user admin from 198.51.100.9 port 44120 ssh2",
      "Failed password for root from 198.51.100.9 port 44121 ssh2",
      "Accepted publickey for indihub from 203.0.113.1 port 50000 ssh2",
    ]);
    expect(ssh.recentFailures24h).toBe(2);
    expect(ssh.topOffenders[0]).toEqual({ ip: "198.51.100.9", count: 2 });

    const ports = parseSsPorts(
      [
        'LISTEN 0 511 127.0.0.1:3500 0.0.0.0:* users:(("node",pid=100,fd=12))',
        'LISTEN 0 511 0.0.0.0:443 0.0.0.0:* users:(("nginx",pid=101,fd=8))',
      ].join("\n"),
    );
    expect(ports).toEqual([
      { proto: "LISTEN", localAddr: "0.0.0.0", port: 443, process: "nginx", exposure: "public" },
      { proto: "LISTEN", localAddr: "127.0.0.1", port: 3500, process: "node", exposure: "loopback" },
    ]);

    const spec = parseOpenApiSpec(
      JSON.stringify({
        paths: {
          "/api/health": {
            get: { tags: ["Health"], summary: "Readiness probe" },
          },
          "/api/orders": {
            post: { tags: ["Orders"], summary: "Create order", security: [{ bearer: [] }] },
          },
        },
      }),
    );
    expect(spec).toHaveLength(2);
    expect(spec[1].secured).toBe(true);
  });
});
