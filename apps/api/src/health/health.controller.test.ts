import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller";

describe("HealthController", () => {
  it("returns the public legacy liveness response", () => {
    const controller = new HealthController({
      liveness: () => ({
        ok: true,
        status: "live" as const,
        service: "indihub-api",
        timestamp: "2026-07-31T00:00:00.000Z",
      }),
    } as never);

    expect(controller.getHealth()).toEqual({
      ok: true,
      status: "live",
      service: "indihub-api",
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
