import { Controller, Get, Inject, Optional, Req, Res } from "@nestjs/common";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { brandConfig } from "@indihub/config";
import { AdminAuthService } from "../auth/admin-auth.service";
import { Public } from "../auth/decorators/public.decorator";
import { HealthService } from "./health.service";

@ApiTags("health")
@Public()
@Controller("health")
export class HealthController {
  constructor(
    @Inject(HealthService) private readonly health: HealthService,
    @Optional() @Inject(AdminAuthService) private readonly adminAuth?: AdminAuthService,
  ) {}

  @Get()
  @ApiOperation({ summary: "Check API liveness using the legacy compatibility endpoint." })
  async getHealth(
    @Req() request?: { headers?: Record<string, string | string[] | undefined> },
  ) {
    const liveness = this.health.liveness();
    if (await this.isAuthenticatedAdmin(request)) {
      return { ...liveness, brand: brandConfig.name };
    }

    return {
      ok: liveness.ok,
      status: liveness.status,
      timestamp: liveness.timestamp,
      brand: brandConfig.name,
    };
  }

  @Get("live")
  @ApiOperation({ summary: "Check whether the API process is alive." })
  async getLiveness(
    @Req() request?: { headers?: Record<string, string | string[] | undefined> },
  ) {
    const liveness = this.health.liveness();
    if (await this.isAuthenticatedAdmin(request)) {
      return liveness;
    }

    return {
      ok: liveness.ok,
      status: liveness.status,
      timestamp: liveness.timestamp,
    };
  }

  @Get("ready")
  @ApiOperation({ summary: "Check required dependency readiness and optional degradation." })
  async getReadiness(
    @Req() request: { headers?: Record<string, string | string[] | undefined> } | undefined,
    @Res({ passthrough: true }) response: Response,
  ) {
    const readiness = await this.health.readiness();
    if (!readiness.ok) response.status(503);
    if (await this.isAuthenticatedAdmin(request)) {
      return readiness;
    }

    return {
      ok: readiness.ok,
      status: readiness.ok ? ("ready" as const) : ("not_ready" as const),
      timestamp: readiness.timestamp,
    };
  }

  private async isAuthenticatedAdmin(
    request?: { headers?: Record<string, string | string[] | undefined> },
  ) {
    if (!request?.headers || !this.adminAuth) {
      return false;
    }

    try {
      return Boolean(await this.adminAuth.resolveRequestHeaders(request.headers));
    } catch {
      return false;
    }
  }
}
