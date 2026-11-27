import { UnauthorizedException } from "@nestjs/common";
import { RoleCode } from "@indihub/database";
import { describe, expect, it, vi } from "vitest";
import { AuthSyncController } from "./auth-sync.controller";

describe("AuthSyncController", () => {
  it("rejects sync-user requests without a matching secret", () => {
    const origSecret = process.env.INDIHUB_AUTH_SYNC_SECRET;
    const controller = new AuthSyncController({ syncAuthUser: vi.fn() } as never, {} as never);

    try {
      process.env.INDIHUB_AUTH_SYNC_SECRET = "expected-sync-secret";
      expect(() =>
        controller.syncUser("wrong-secret", { clerkUserId: "clerk_1", email: "user@example.com" }),
      ).toThrow(UnauthorizedException);
      expect(() =>
        controller.syncUser(undefined, { clerkUserId: "clerk_1", email: "user@example.com" }),
      ).toThrow(UnauthorizedException);
    } finally {
      if (origSecret === undefined) delete process.env.INDIHUB_AUTH_SYNC_SECRET;
      else process.env.INDIHUB_AUTH_SYNC_SECRET = origSecret;
    }
  });

  it("forces public current-user sync into the customer role", async () => {
    const profile = {
      clerkUserId: "clerk_1",
      email: "customer@example.com",
      defaultRole: RoleCode.CUSTOMER
    };
    const authUsersService = {
      syncAuthUser: vi.fn().mockResolvedValue({ synced: true })
    };
    const clerkAuthService = {
      resolveSessionProfile: vi.fn().mockResolvedValue(profile)
    };

    const controller = new AuthSyncController(authUsersService as never, clerkAuthService as never);

    const result = await controller.syncCurrentUser("Bearer token", undefined, {
      email: "customer@example.com",
      defaultRole: RoleCode.ADMIN
    });

    expect(result).toEqual({ synced: true });

    expect(clerkAuthService.resolveSessionProfile).toHaveBeenCalledWith("Bearer token", {
      email: "customer@example.com",
      defaultRole: RoleCode.CUSTOMER
    });
  });

  it("encrypts current-user sync only when the client advertises encrypted response support", async () => {
    const profile = {
      clerkUserId: "clerk_1",
      email: "customer@example.com",
      defaultRole: RoleCode.CUSTOMER
    };
    const authUsersService = {
      syncAuthUser: vi.fn().mockResolvedValue({ synced: true })
    };
    const clerkAuthService = {
      resolveSessionProfile: vi.fn().mockResolvedValue(profile)
    };

    const controller = new AuthSyncController(authUsersService as never, clerkAuthService as never);

    const result = await controller.syncCurrentUser("Bearer token", "A256GCM", {
      email: "customer@example.com",
      defaultRole: RoleCode.ADMIN
    });

    expect(result).toMatchObject({
      encrypted: true,
      alg: "A256GCM"
    });
    expect(JSON.stringify(result)).not.toContain("customer@example.com");

    expect(clerkAuthService.resolveSessionProfile).toHaveBeenCalledWith("Bearer token", {
      email: "customer@example.com",
      defaultRole: RoleCode.CUSTOMER
    });
  });
});
