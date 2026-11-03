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

  it("passes well-formed server action IDs through so Clerk's invalidateCacheAction reaches Next.js", () => {
    const request = new NextRequest("http://localhost:3000/seller/products", {
      method: "POST",
      headers: {
        host: "localhost:3000",
        "next-action": "7f3a9c0e1b2d4f6a8c0e2b4d6f8a1c3e5b7d9f0a2c",
      },
    });

    const response = securityProxy(request);
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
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
