import crypto from "node:crypto";
import type http from "node:http";
import { describe, expect, it } from "vitest";
import {
  parseAuthLog,
  parseCsfDeny,
  parseOpenApiSpec,
  parsePromTextfile,
  parseSsPorts,
  validateBlockIp,
  validateContainerName,
  validateSnapshotId,
} from "./allowlist.js";
import { verifyMutationOrigin, verifySignedJwtWithKey, type AccessAuthConfig } from "./auth.js";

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
  kid = "test-kid",
): string {
  const header = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", kid }));
  const body = b64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  const sig = crypto.sign("RSA-SHA256", Buffer.from(data), privateKey);
  return `${data}.${b64url(sig)}`;
}

describe("Cloudflare Access JWT & CSRF origin guards", () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const cfg: AccessAuthConfig = {
    teamDomain: "https://proud-band-92d7.cloudflareaccess.com",
    audTag: "aud-dev-prod-123",
    allowedEmails: new Set(["vsgroupstn@gmail.com", "krishkishoreks@gmail.com"]),
    expectedOrigin: "https://dev-prod.1handindia.com",
    bypassForDev: false,
  };

  it("accepts a valid RS256 Access token for an allowlisted admin email", () => {
    const now = 1_800_000_000;
    const token = makeSignedJwt(
      {
        iss: cfg.teamDomain,
        aud: [cfg.audTag],
        email: "KRISHKISHOREKS@gmail.com",
        exp: now + 300,
        nbf: now - 30,
      },
      privateKey,
    );
    const verified = verifySignedJwtWithKey(token, publicKey, cfg, now);
    expect(verified.email).toBe("krishkishoreks@gmail.com");
  });

  it("rejects wrong audience tag, expired token, or non-allowlisted email", () => {
    const now = 1_800_000_000;
    const badAud = makeSignedJwt(
      { iss: cfg.teamDomain, aud: ["wrong-aud"], email: "vsgroupstn@gmail.com", exp: now + 300 },
      privateKey,
    );
    expect(() => verifySignedJwtWithKey(badAud, publicKey, cfg, now)).toThrow(/audience/i);

    const expired = makeSignedJwt(
      { iss: cfg.teamDomain, aud: [cfg.audTag], email: "vsgroupstn@gmail.com", exp: now - 5 },
      privateKey,
    );
    expect(() => verifySignedJwtWithKey(expired, publicKey, cfg, now)).toThrow(/expired/i);

    const outsider = makeSignedJwt(
      { iss: cfg.teamDomain, aud: [cfg.audTag], email: "attacker@evil.com", exp: now + 300 },
      privateKey,
    );
    expect(() => verifySignedJwtWithKey(outsider, publicKey, cfg, now)).toThrow(/not authorized/i);
  });

  it("verifies CSRF Origin / Referer and Sec-Fetch-Site on POST requests", () => {
    const goodReq = {
      headers: {
        origin: "https://dev-prod.1handindia.com",
        "sec-fetch-site": "same-origin",
      },
    } as unknown as http.IncomingMessage;
    expect(verifyMutationOrigin(goodReq, cfg)).toBe(true);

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
  });
});

describe("Strict ops allowlists & IP validation", () => {
  it("allows only known indihub/portainer containers for restart & logs", () => {
    expect(validateContainerName("indihub-api-blue")).toBe("indihub-api-blue");
    expect(validateContainerName("indihub-grafana")).toBe("indihub-grafana");
    expect(validateContainerName("portainer")).toBe("portainer");
    expect(validateContainerName("postgres")).toBeNull();
    expect(validateContainerName("indihub-api-blue; rm -rf /")).toBeNull();
  });

  it("validates restic snapshot IDs strictly", () => {
    expect(validateSnapshotId("84def3c5")).toBe("84def3c5");
    expect(validateSnapshotId("latest")).toBe("latest");
    expect(validateSnapshotId("../etc/passwd")).toBeNull();
    expect(validateSnapshotId("84def3c5 && whoami")).toBeNull();
  });

  it("blocks private/loopback/reserved IPs from csf deny", () => {
    expect(validateBlockIp("127.0.0.1").ok).toBe(false);
    expect(validateBlockIp("10.0.2.15").ok).toBe(false);
    expect(validateBlockIp("172.17.0.2").ok).toBe(false);
    expect(validateBlockIp("192.168.1.1").ok).toBe(false);
    expect(validateBlockIp("203.0.113.42/24")).toEqual({ ok: true, ip: "203.0.113.42/24" });
    expect(validateBlockIp("198.51.100.7")).toEqual({ ok: true, ip: "198.51.100.7" });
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
