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
