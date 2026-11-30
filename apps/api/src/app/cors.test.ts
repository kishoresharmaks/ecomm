import type { IncomingMessage } from "node:http";
import { describe, expect, it } from "vitest";
import { createCorsOptions, createWebSocketGatewayOptions, isCorsOriginAllowed, parseCorsOrigins } from "./cors";

function checkOrigin(origin: string | undefined, env: NodeJS.ProcessEnv) {
  const options = createCorsOptions(env);
  let allowed: boolean | undefined;
  options.origin(origin, (error, result) => {
    if (error) {
      throw error;
    }
    allowed = result;
  });
  return allowed;
}

describe("createCorsOptions", () => {
  it("allows the configured production web origin", () => {
    expect(
      checkOrigin("https://1handindia.com", {
        API_CORS_ORIGINS: "https://1handindia.com,https://www.1handindia.com,https://api.1handindia.com",
      }),
    ).toBe(true);
  });

  it("trims spaces and quotes in configured origins", () => {
    expect(parseCorsOrigins('"https://1handindia.com", https://api.1handindia.com')).toEqual(
      new Set(["https://1handindia.com", "https://api.1handindia.com"]),
    );
  });

  it("allows the API origin when explicitly configured", () => {
    expect(
      checkOrigin("https://api.1handindia.com", {
        API_CORS_ORIGINS: "https://1handindia.com,https://www.1handindia.com,https://api.1handindia.com",
        NODE_ENV: "production",
      }),
    ).toBe(true);
  });

  it("allows private network origins during development", () => {
    expect(checkOrigin("http://192.168.1.44:3000", { NODE_ENV: "development" })).toBe(true);
    expect(checkOrigin("http://10.0.0.12:5173", { NODE_ENV: "development" })).toBe(true);
    expect(checkOrigin("http://172.20.1.8:3000", { NODE_ENV: "development" })).toBe(true);
  });

  it("blocks unconfigured private origins in production", () => {
    expect(
      checkOrigin("http://192.168.1.44:3000", {
        API_CORS_ORIGINS: "https://1handindia.com",
        NODE_ENV: "production",
      }),
    ).toBe(false);
  });

  it("shares the same origin policy with cookie-authenticated admin requests", () => {
    expect(isCorsOriginAllowed("https://1handindia.com", { NODE_ENV: "production" })).toBe(true);
    expect(isCorsOriginAllowed("https://attacker.example", { NODE_ENV: "production" })).toBe(false);
  });

  it("enforces origin whitelist and buffer limits on WebSocket gateways", () => {
    const options = createWebSocketGatewayOptions("/chat", {
      API_CORS_ORIGINS: "https://1handindia.com",
      NODE_ENV: "production",
    });

    expect(options.namespace).toBe("/chat");
    expect(options.maxHttpBufferSize).toBe(128 * 1024);

    let rejected: { err?: string | null | undefined; ok?: boolean | undefined } = {};
    options.allowRequest({ headers: { origin: "https://attacker.example" } } as IncomingMessage, (err, ok) => {
      rejected = { err, ok };
    });
    expect(rejected).toEqual({ err: "Origin not allowed.", ok: false });

    let allowedWeb: { err?: string | null | undefined; ok?: boolean | undefined } = {};
    options.allowRequest({ headers: { origin: "https://1handindia.com" } } as IncomingMessage, (err, ok) => {
      allowedWeb = { err, ok };
    });
    expect(allowedWeb).toEqual({ err: null, ok: true });

    let allowedNative: { err?: string | null | undefined; ok?: boolean | undefined } = {};
    options.allowRequest({ headers: {} } as IncomingMessage, (err, ok) => {
      allowedNative = { err, ok };
    });
    expect(allowedNative).toEqual({ err: null, ok: true });
  });
});
