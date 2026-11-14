import { afterEach, describe, expect, it, vi } from "vitest";
import {
  processDueSellerGstLifecycle,
  isConnectionRefusedError,
  normalizeInternalApiBaseUrl,
} from "./seller-gst-lifecycle-worker";

describe("Seller GST lifecycle worker", () => {
  afterEach(() => {
    delete process.env.INTERNAL_API_SECRET;
    delete process.env.INTERNAL_API_URL;
    delete process.env.NEXT_PUBLIC_API_URL;
  });

  it("posts batch request to protected internal API", async () => {
    process.env.INTERNAL_API_SECRET = "test-internal-secret";
    process.env.INTERNAL_API_URL = "http://localhost:4000";
    const request = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          checked: 5,
          reverified: 4,
          flagged: 1,
          failed: 0,
          cutoff: "2026-11-14T12:00:00.000Z",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await processDueSellerGstLifecycle(25, request);
    expect(result).toMatchObject({
      checked: 5,
      reverified: 4,
      flagged: 1,
    });
    expect(request).toHaveBeenCalledWith(
      "http://localhost:4000/api/internal/sellers/reverify-due-gst",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-internal-secret": "test-internal-secret",
        },
        body: JSON.stringify({ batchSize: 25 }),
      },
    );
  });

  it("requires the shared internal API secret", async () => {
    await expect(processDueSellerGstLifecycle(25, vi.fn())).rejects.toThrow(
      "INTERNAL_API_SECRET is missing.",
    );
  });

  it("identifies ECONNREFUSED network errors", () => {
    expect(isConnectionRefusedError(new Error("connect ECONNREFUSED 127.0.0.1:4000"))).toBe(true);
    expect(isConnectionRefusedError(new Error("Status 500"))).toBe(false);
  });

  it("normalizes base URL correctly", () => {
    expect(normalizeInternalApiBaseUrl("http://localhost:4000")).toBe("http://localhost:4000/api");
    expect(normalizeInternalApiBaseUrl("http://localhost:4000/api")).toBe("http://localhost:4000/api");
    expect(normalizeInternalApiBaseUrl("http://localhost:4000/api/")).toBe("http://localhost:4000/api");
  });
});
