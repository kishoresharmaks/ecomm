import { RoleCode, UserStatus } from "@indihub/database";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatGateway } from "./chat.gateway";

describe("ChatGateway", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const originalProd = process.env.INDIHUB_PRODUCTION;
  const originalAllowDev = process.env.INDIHUB_ALLOW_DEV_AUTH;

  const chatService = {
    setBroadcaster: vi.fn(),
  };
  const adminAuthService = {
    resolveRequestHeaders: vi.fn(),
  };
  const clerkAuthService = {
    verifyAuthorizationHeader: vi.fn(),
  };
  const prisma = {
    client: {
      user: {
        findFirst: vi.fn(),
      },
      chatConversation: {
        findUnique: vi.fn(),
        findFirst: vi.fn(),
      },
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    adminAuthService.resolveRequestHeaders.mockResolvedValue(null);
  });

  afterEach(() => {
    process.env.NODE_ENV = originalNodeEnv;
    if (originalProd === undefined) delete process.env.INDIHUB_PRODUCTION;
    else process.env.INDIHUB_PRODUCTION = originalProd;
    if (originalAllowDev === undefined) delete process.env.INDIHUB_ALLOW_DEV_AUTH;
    else process.env.INDIHUB_ALLOW_DEV_AUTH = originalAllowDev;
  });

  it("rejects raw platformUserId and clerkUserId spoofing when production mode is active", async () => {
    process.env.INDIHUB_PRODUCTION = "true";
    const gateway = new ChatGateway(
      chatService as never,
      adminAuthService as never,
      clerkAuthService as never,
      prisma as never,
    );

    const platformSpoofClient = {
      id: "sock-1",
      handshake: { headers: {}, auth: { platformUserId: "admin-uuid" } },
      data: {},
      disconnect: vi.fn(),
    };
    await gateway.handleConnection(platformSpoofClient as never);
    expect(platformSpoofClient.disconnect).toHaveBeenCalledWith(true);
    expect(platformSpoofClient.data).toEqual({});
    expect(prisma.client.user.findFirst).not.toHaveBeenCalled();

    const clerkSpoofClient = {
      id: "sock-2",
      handshake: { headers: {}, auth: { clerkUserId: "user_victim" } },
      data: {},
      disconnect: vi.fn(),
    };
    await gateway.handleConnection(clerkSpoofClient as never);
    expect(clerkSpoofClient.disconnect).toHaveBeenCalledWith(true);
    expect(prisma.client.user.findFirst).not.toHaveBeenCalled();
  });

  it("rejects disabled users even with a verified Clerk token", async () => {
    process.env.INDIHUB_PRODUCTION = "true";
    clerkAuthService.verifyAuthorizationHeader.mockResolvedValue("clerk_disabled");
    prisma.client.user.findFirst.mockResolvedValue({
      id: "user-disabled",
      clerkUserId: "clerk_disabled",
      email: "disabled@example.com",
      status: UserStatus.DISABLED,
      userRoles: [{ role: { code: RoleCode.CUSTOMER, rolePermissions: [] } }],
    });

    const gateway = new ChatGateway(
      chatService as never,
      adminAuthService as never,
      clerkAuthService as never,
      prisma as never,
    );
    const client = {
      id: "sock-3",
      handshake: { headers: {}, auth: { clerkToken: "valid-jwt" } },
      data: {},
      disconnect: vi.fn(),
    };

    await gateway.handleConnection(client as never);
    expect(clerkAuthService.verifyAuthorizationHeader).toHaveBeenCalledWith("Bearer valid-jwt");
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.data).toEqual({});
  });

  it("authenticates an active Clerk user in production with a verified token", async () => {
    process.env.INDIHUB_PRODUCTION = "true";
    clerkAuthService.verifyAuthorizationHeader.mockResolvedValue("clerk_active");
    prisma.client.user.findFirst.mockResolvedValue({
      id: "user-active",
      clerkUserId: "clerk_active",
      email: "buyer@example.com",
      status: UserStatus.ACTIVE,
      userRoles: [
        {
          role: {
            code: RoleCode.CUSTOMER,
            rolePermissions: [{ permission: { code: "chat.use" } }],
          },
        },
      ],
    });

    const gateway = new ChatGateway(
      chatService as never,
      adminAuthService as never,
      clerkAuthService as never,
      prisma as never,
    );
    const client = {
      id: "sock-4",
      handshake: { headers: {}, auth: { clerkToken: "valid-jwt" } },
      data: {} as { user?: unknown },
      disconnect: vi.fn(),
    };

    await gateway.handleConnection(client as never);
    expect(client.disconnect).not.toHaveBeenCalled();
    expect(client.data.user).toMatchObject({
      id: "user-active",
      clerkUserId: "clerk_active",
      roles: [RoleCode.CUSTOMER],
      authProvider: "CLERK",
    });
  });
});
