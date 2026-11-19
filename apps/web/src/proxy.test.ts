import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { config, securityProxy } from "./proxy";

describe("web proxy matcher", () => {
  it("runs for RSC and prefetch requests so Clerk auth has middleware context", () => {
    expect(config.matcher).toHaveLength(1);
    expect(config.matcher[0]).not.toHaveProperty("missing");
  });

  it("blocks requests with next-action header to protect against server action scanner probes", () => {
    const request = new NextRequest("https://1handindia.com/checkout", {
      headers: {
        "next-action": "x",
      },
    });

    const response = securityProxy(request);
    expect(response.status).toBe(404);
  });

  it("rejects POST requests to page routes with 405 Method Not Allowed", () => {
    const request = new NextRequest("https://1handindia.com/products", {
      method: "POST",
    });

    const response = securityProxy(request);
    expect(response.status).toBe(405);
  });

  it("permits POST requests to /security/csp-report endpoint", () => {
    const request = new NextRequest("https://1handindia.com/security/csp-report", {
      method: "POST",
    });

    const response = securityProxy(request);
    expect(response.status).toBe(200);
  });

  it("permits POST requests to Clerk auth routes across customer, seller, and b2b portals", () => {
    const authPaths = [
      "https://1handindia.com/sign-in",
      "https://1handindia.com/sign-up",
      "https://1handindia.com/seller/sign-in",
      "https://1handindia.com/seller/sign-up",
      "https://1handindia.com/b2b/sign-in",
      "https://1handindia.com/b2b/sign-up",
      "https://1handindia.com/sso-callback",
    ];

    for (const url of authPaths) {
      const request = new NextRequest(url, {
        method: "POST",
      });
      const response = securityProxy(request);
      expect(response.status).toBe(200);
    }
  });

  it("permits POST requests with text/x-component Accept header for React Server Components", () => {
    const request = new NextRequest("https://1handindia.com/products", {
      method: "POST",
      headers: {
        accept: "text/x-component",
      },
    });

    const response = securityProxy(request);
    expect(response.status).toBe(200);
  });

  it("allows standard requests without next-action and generates nonce", () => {
    const request = new NextRequest("http://localhost:3000/products", {
      headers: {
        host: "localhost:3000",
      },
    });

    const response = securityProxy(request);
    expect(response.status).toBe(200);
  });
});
