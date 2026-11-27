import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller";

describe("HealthController", () => {
  it("hides internal service name on unauthenticated liveness responses", async () => {
    const controller = new HealthController({
      liveness: () => ({
        ok: true,
        status: "live" as const,
        service: "indihub-api",
        timestamp: "2026-07-31T00:00:00.000Z",
      }),
    } as never);

    await expect(controller.getHealth({ headers: {} })).resolves.toEqual({
      ok: true,
      status: "live",
      timestamp: "2026-07-31T00:00:00.000Z",
      brand: "1HandIndia",
    });

    await expect(controller.getLiveness({ headers: {} })).resolves.toEqual({
      ok: true,
      status: "live",
      timestamp: "2026-07-31T00:00:00.000Z",
    });
  });

  it("returns service name on liveness for authenticated admins and ignores invalid cookies", async () => {
    const liveness = {
      ok: true,
      status: "live" as const,
      service: "indihub-api",
      timestamp: "2026-07-31T00:00:00.000Z",
    };
    const controller = new HealthController(
      { liveness: () => liveness } as never,
      {
        resolveRequestHeaders: async (headers: Record<string, unknown>) => {
          if (headers.authorization === "Bearer expired") {
            throw new Error("Admin session has expired.");
          }
          return headers.authorization ? { id: "admin_1" } : null;
        },
      } as never,
    );

    await expect(controller.getHealth({ headers: { authorization: "Bearer ih_admin_x" } })).resolves.toEqual({
      ...liveness,
      brand: "1HandIndia",
    });

    await expect(controller.getHealth({ headers: { authorization: "Bearer expired" } })).resolves.toEqual({
      ok: true,
      status: "live",
      timestamp: "2026-07-31T00:00:00.000Z",
      brand: "1HandIndia",
    });
  });

  it("hides internal dependency telemetry on unauthenticated readiness probes", async () => {
    const controller = new HealthController(
      {
        readiness: async () => ({
          ok: true,
          status: "degraded" as const,
          service: "indihub-api",
          timestamp: "2026-07-31T00:00:00.000Z",
          checks: {
            database: { status: "available" as const },
            redis: { status: "not_configured" as const },
          },
        }),
      } as never,
      { resolveRequestHeaders: async () => null } as never,
    );
    const response = { status: () => {} } as never;

    await expect(controller.getReadiness({ headers: {} }, response)).resolves.toEqual({
      ok: true,
      status: "ready",
      timestamp: "2026-07-31T00:00:00.000Z",
    });
  });

  it("returns full readiness telemetry for authenticated admin requests", async () => {
    const fullReadiness = {
      ok: true,
      status: "degraded" as const,
      service: "indihub-api",
      timestamp: "2026-07-31T00:00:00.000Z",
      checks: {
        database: { status: "available" as const },
        redis: { status: "not_configured" as const },
      },
    };
    const controller = new HealthController(
      { readiness: async () => fullReadiness } as never,
      { resolveRequestHeaders: async () => ({ id: "admin_1" }) } as never,
    );
    const response = { status: () => {} } as never;

    await expect(controller.getReadiness({ headers: { authorization: "Bearer ih_admin_x" } }, response)).resolves.toEqual(
      fullReadiness,
    );
  });
});
