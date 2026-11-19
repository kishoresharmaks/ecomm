import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST, extractCspViolations, isNoisyCspUrl } from "./route";

describe("CSP Report API route", () => {
  it("GET returns status ready", async () => {
    const response = GET();
    const data = await response.json();
    expect(response.status).toBe(200);
    expect(data).toEqual({ status: "ready" });
  });

  it("identifies noisy CSP urls accurately", () => {
    expect(isNoisyCspUrl("eval")).toBe(true);
    expect(isNoisyCspUrl("inline")).toBe(true);
    expect(isNoisyCspUrl("chrome-extension://abcdef/script.js")).toBe(true);
    expect(isNoisyCspUrl("moz-extension://abcdef/script.js")).toBe(true);
    expect(isNoisyCspUrl("about:blank")).toBe(true);
    expect(
      isNoisyCspUrl("https://1handindia.com/cdn-cgi/scripts/5c5dd728/cloudflare-static/email-decode.min.js"),
    ).toBe(true);
    expect(isNoisyCspUrl("https://evil-script.com/exploit.js")).toBe(false);
  });

  it("extracts CSP violations from Reporting API json array", () => {
    const raw = JSON.stringify([
      {
        body: {
          blockedURL: "eval",
          effectiveDirective: "script-src",
        },
      },
    ]);

    const extracted = extractCspViolations(raw);
    expect(extracted).toEqual([{ blockedUrl: "eval", directive: "script-src" }]);
  });

  it("extracts CSP violations from legacy csp-report wrapper", () => {
    const raw = JSON.stringify({
      "csp-report": {
        "blocked-uri": "https://suspicious-domain.com/tracker.js",
        "effective-directive": "script-src",
      },
    });

    const extracted = extractCspViolations(raw);
    expect(extracted).toEqual([
      {
        blockedUrl: "https://suspicious-domain.com/tracker.js",
        directive: "script-src",
      },
    ]);
  });

  it("POST handles benign eval report without emitting console.warn", async () => {
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const request = new NextRequest("https://1handindia.com/security/csp-report", {
      method: "POST",
      headers: { "content-type": "application/reports+json" },
      body: JSON.stringify([
        {
          body: {
            blockedURL: "eval",
            effectiveDirective: "script-src",
          },
        },
      ]),
    });

    const response = await POST(request);
    expect(response.status).toBe(204);
    expect(infoSpy).toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();

    infoSpy.mockRestore();
    warnSpy.mockRestore();
  });

  it("POST logs warning for genuine external script violation", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const request = new NextRequest("https://1handindia.com/security/csp-report", {
      method: "POST",
      headers: { "content-type": "application/reports+json" },
      body: JSON.stringify([
        {
          body: {
            blockedURL: "https://external-malicious.com/stealer.js",
            effectiveDirective: "script-src",
          },
        },
      ]),
    });

    const response = await POST(request);
    expect(response.status).toBe(204);
    expect(warnSpy).toHaveBeenCalled();

    warnSpy.mockRestore();
  });
});
