import { Body, Controller, Headers, Inject, Post, UnauthorizedException } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import { ApiTags, ApiOperation } from "@nestjs/swagger";
import { Public } from "../auth/decorators/public.decorator";
import { OrdersService } from "./orders.service";

type InternalBatchAssignDto = {
  orderIds?: string[];
  shipmentIds?: string[];
};

@Public()
@ApiTags("Internal Operations")
@Controller("internal/delivery")
export class InternalOrdersController {
  constructor(@Inject(OrdersService) private readonly ordersService: OrdersService) {}

  @ApiOperation({ summary: "Batch assign delivery partners to grouped orders" })
  @Post("batch-assign")
  async batchAssign(
    @Headers("x-internal-secret") secret: string | undefined,
    @Body() dto: InternalBatchAssignDto
  ) {
    const expectedSecret = process.env.INTERNAL_API_SECRET;
    if (!expectedSecret || !secret) {
      throw new UnauthorizedException("Invalid internal secret");
    }

    const secretHash = createHash("sha256").update(secret).digest();
    const expectedHash = createHash("sha256").update(expectedSecret).digest();
    if (!timingSafeEqual(secretHash, expectedHash)) {
      throw new UnauthorizedException("Invalid internal secret");
    }

    const orderIds = Array.from(new Set(dto.orderIds ?? []));
    const shipmentIds = Array.from(new Set(dto.shipmentIds ?? []));

    if (orderIds.length === 0 && shipmentIds.length === 0) {
      return { success: true, count: 0 };
    }

    // Fetch the full order payloads
    const orders = [];
    for (const id of orderIds) {
        const order = await this.ordersService.getOrderByIdOrThrow(id);
        orders.push(order);
    }

    await this.ordersService.autoAssignDeliveryBatch(
      orders,
      null,
      "Auto assigned by background batching engine.",
      { shipmentIds },
    );
    
    return { success: true, count: shipmentIds.length || orders.length };
  }
}
