import { describe, expect, it } from "vitest";
import {
  API_ENDPOINTS_REGISTRY,
  buildCurlCommand,
  computeTelemetryStats,
  formatResponseBodyPreview,
  type EndpointProbeResult,
} from "./admin-api-monitor-registry";

describe("Admin API Monitor Endpoint Registry", () => {
  it("contains valid endpoints covering all core platform domains", () => {
    expect(API_ENDPOINTS_REGISTRY.length).toBeGreaterThanOrEqual(20);

    const groups = new Set(API_ENDPOINTS_REGISTRY.map((ep) => ep.group));
    expect(groups.has("CORE_HEALTH")).toBe(true);
    expect(groups.has("STOREFRONT")).toBe(true);
    expect(groups.has("SEARCH_LOCATIONS")).toBe(true);
    expect(groups.has("ADMIN_OPS")).toBe(true);
    expect(groups.has("COMMERCE_CART")).toBe(true);
    expect(groups.has("B2B_WHOLESALE")).toBe(true);
    expect(groups.has("FINANCE_SETTLEMENTS")).toBe(true);
    expect(groups.has("RETURNS_SUPPORT")).toBe(true);
  });

  it("ensures each endpoint has a well-formed path, method, and expected status", () => {
    const ids = new Set<string>();

    for (const ep of API_ENDPOINTS_REGISTRY) {
      // Unique ID
      expect(ids.has(ep.id)).toBe(false);
      ids.add(ep.id);

      // Path starts with /api/
      expect(ep.path.startsWith("/api/")).toBe(true);

      // Method is GET or POST
      expect(["GET", "POST"]).toContain(ep.method);

      // Expected statuses are valid HTTP numbers
      expect(ep.expectedStatus.length).toBeGreaterThan(0);
      for (const status of ep.expectedStatus) {
        expect(status).toBeGreaterThanOrEqual(200);
        expect(status).toBeLessThan(600);
      }

      // Non-empty description and name
      expect(ep.name.trim().length).toBeGreaterThan(0);
      expect(ep.description.trim().length).toBeGreaterThan(0);
    }
  });

  it("marks admin and finance routes with authRequired = true", () => {
    const adminEndpoints = API_ENDPOINTS_REGISTRY.filter(
      (ep) => ep.group === "ADMIN_OPS" || ep.group === "FINANCE_SETTLEMENTS",
    );
    expect(adminEndpoints.length).toBeGreaterThan(0);
    for (const ep of adminEndpoints) {
      expect(ep.authRequired).toBe(true);
    }
  });

  it("marks core health probes with authRequired = false", () => {
    const healthEndpoints = API_ENDPOINTS_REGISTRY.filter((ep) => ep.group === "CORE_HEALTH");
    expect(healthEndpoints.length).toBeGreaterThan(0);
    for (const ep of healthEndpoints) {
      expect(ep.authRequired).toBe(false);
    }
  });

  it("uses the protected admin location coverage route", () => {
    expect(API_ENDPOINTS_REGISTRY.find((endpoint) => endpoint.id === "locations-coverage")?.path).toBe(
      "/api/admin/locations/coverage",
    );
  });

  it("keeps telemetry previews bounded without changing small JSON payloads", () => {
    expect(formatResponseBodyPreview('{"ok":true}')).toBe('{\n  "ok": true\n}');
    expect(formatResponseBodyPreview("x".repeat(9 * 1024))).toContain("response preview truncated");
  });

  it("builds a complete cURL command with optional bearer token", () => {
    const testEp = API_ENDPOINTS_REGISTRY[0]!;
    const curlNoToken = buildCurlCommand("https://api.1handindia.com", testEp, null, false);
    expect(curlNoToken).toContain(`curl -X GET "https://api.1handindia.com${testEp.path}"`);
    expect(curlNoToken).not.toContain("Authorization");

    const curlWithToken = buildCurlCommand("https://api.1handindia.com", testEp, "test-token-123", true);
    expect(curlWithToken).toContain('Authorization: Bearer test-token-123');
  });

  it("computes accurate telemetry statistics", () => {
    const dummyResults: Record<string, EndpointProbeResult> = {
      ep1: {
        status: "SUCCESS",
        statusCode: 200,
        statusText: "OK",
        latencyMs: 50,
        payloadSizeBytes: 1024,
        responseHeaders: {},
        responseBodyPreview: null,
        checkedAt: "10:00:00 AM",
        errorMessage: null,
      },
      ep2: {
        status: "SUCCESS",
        statusCode: 200,
        statusText: "OK",
        latencyMs: 150,
        payloadSizeBytes: 2048,
        responseHeaders: {},
        responseBodyPreview: null,
        checkedAt: "10:00:01 AM",
        errorMessage: null,
      },
      ep3: {
        status: "ERROR",
        statusCode: 500,
        statusText: "Internal Server Error",
        latencyMs: 300,
        payloadSizeBytes: 512,
        responseHeaders: {},
        responseBodyPreview: null,
        checkedAt: "10:00:02 AM",
        errorMessage: "Boom",
      },
    };

    const stats = computeTelemetryStats(dummyResults);
    expect(stats.totalChecked).toBe(3);
    expect(stats.successful).toBe(2);
    expect(stats.errors).toBe(1);
    expect(stats.avgLatency).toBe(167); // (50 + 150 + 300) / 3 = 166.6 -> 167
    expect(stats.minLatency).toBe(50);
    expect(stats.maxLatency).toBe(300);
    expect(stats.healthScore).toBe(67); // 2/3 = 66.6 -> 67%
  });

  it("excludes skipped protected probes from health scoring", () => {
    const stats = computeTelemetryStats({
      protected: {
        status: "SKIPPED",
        statusCode: null,
        statusText: "Authentication required",
        latencyMs: null,
        payloadSizeBytes: null,
        responseHeaders: {},
        responseBodyPreview: null,
        checkedAt: "10:00:00 AM",
        errorMessage: null,
      },
    });

    expect(stats.totalChecked).toBe(0);
    expect(stats.skipped).toBe(1);
    expect(stats.healthScore).toBe(100);
  });
});
