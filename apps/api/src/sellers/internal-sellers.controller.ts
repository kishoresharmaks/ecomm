import { Body, Controller, Headers, Inject, Post, UnauthorizedException } from "@nestjs/common";
import { createHash, timingSafeEqual } from "node:crypto";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import { Public } from "../auth/decorators/public.decorator";
import { SellersService } from "./sellers.service";

type InternalReverifyGstDto = {
  batchSize?: number;
};

@Public()
@ApiTags("Internal Operations")
@Controller("internal/sellers")
export class InternalSellersController {
  constructor(@Inject(SellersService) private readonly sellersService: SellersService) {}

  @ApiOperation({ summary: "Batch re-verify sellers with due GST lifecycle expirations." })
  @Post("reverify-due-gst")
  async reverifyDueGst(
    @Headers("x-internal-secret") secret: string | undefined,
    @Body() dto: InternalReverifyGstDto,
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

    return this.sellersService.reverifyDueGstLifecycleBatch(dto.batchSize ?? 25);
  }
}
