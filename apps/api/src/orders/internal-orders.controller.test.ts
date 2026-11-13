import { UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";
import { InternalOrdersController } from "./internal-orders.controller";

describe("InternalOrdersController", () => {
  afterEach(() => {
    delete process.env.INTERNAL_API_SECRET;
  });

  it("rejects missing or incorrect internal secrets with timingSafeEqual", async () => {
    process.env.INTERNAL_API_SECRET = "expected-secret";
    const controller = new InternalOrdersController({
      getOrderByIdOrThrow: vi.fn(),
      autoAssignDeliveryBatch: vi.fn(),
    } as never);

    await expect(controller.batchAssign(undefined, {})).rejects.toThrow(
      UnauthorizedException,
    );
    await expect(controller.batchAssign("wrong-secret", {})).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it("returns zero count when both orderIds and shipmentIds are empty", async () => {
    process.env.INTERNAL_API_SECRET = "expected-secret";
    const autoAssign = vi.fn();
    const controller = new InternalOrdersController({
      getOrderByIdOrThrow: vi.fn(),
      autoAssignDeliveryBatch: autoAssign,
    } as never);

    const result = await controller.batchAssign("expected-secret", {
      orderIds: [],
      shipmentIds: [],
    });

    expect(result).toEqual({ success: true, count: 0 });
    expect(autoAssign).not.toHaveBeenCalled();
  });

  it("fetches orders and invokes autoAssignDeliveryBatch with valid secret", async () => {
    process.env.INTERNAL_API_SECRET = "expected-secret";
    const mockOrder = { id: "ord-1", orderNumber: "ORD-1" };
    const getOrder = vi.fn().mockResolvedValue(mockOrder);
    const autoAssign = vi.fn().mockResolvedValue({ assignedCount: 1 });
    const controller = new InternalOrdersController({
      getOrderByIdOrThrow: getOrder,
      autoAssignDeliveryBatch: autoAssign,
    } as never);

    const result = await controller.batchAssign("expected-secret", {
      orderIds: ["ord-1"],
      shipmentIds: ["ship-1"],
    });

    expect(result).toEqual({ success: true, count: 1 });
    expect(getOrder).toHaveBeenCalledWith("ord-1");
    expect(autoAssign).toHaveBeenCalledWith(
      [mockOrder],
      null,
      "Auto assigned by background batching engine.",
      { shipmentIds: ["ship-1"] },
    );
  });
});
