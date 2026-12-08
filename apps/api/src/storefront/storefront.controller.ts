import { Controller, Get, Header, Headers, Inject, Query, Res } from "@nestjs/common";
import { ApiHeader, ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Response } from "express";
import { Public } from "../auth/decorators/public.decorator";
import { ProductQueryDto } from "../products/dto/product-query.dto";
import { PublicSellerQueryDto } from "../sellers/dto/public-seller-query.dto";
import { StorefrontService } from "./storefront.service";

@ApiTags("Storefront")
@Public()
@Controller("storefront")
export class StorefrontController {
  constructor(@Inject(StorefrontService) private readonly storefrontService: StorefrontService) {}

  @Get("home")
  @ApiOperation({ summary: "Read the dynamic storefront homepage payload." })
  @ApiHeader({ name: "Authorization", required: false })
  getHome(
    @Query() query: PublicSellerQueryDto,
    @Headers("authorization") authorizationHeader: string | undefined,
    @Headers("x-clerk-user-id") clerkUserId: string | undefined,
    @Headers("x-indihub-dev-clerk-id") devClerkUserId: string | undefined,
    @Headers("x-indihub-user-id") platformUserId: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const optionalClerkUserId = clerkUserId ?? devClerkUserId;
    const isAuthenticated = Boolean(authorizationHeader || optionalClerkUserId || platformUserId);
    res.setHeader(
      "Cache-Control",
      isAuthenticated
        ? "private, no-cache, no-store, must-revalidate"
        : "public, max-age=30, stale-while-revalidate=60",
    );
    res.setHeader("Vary", "Authorization");
    const options = {
      ...(authorizationHeader ? { authorizationHeader } : {}),
      ...(optionalClerkUserId ? { clerkUserId: optionalClerkUserId } : {}),
      ...(platformUserId ? { platformUserId } : {}),
    };
    return this.storefrontService.getHome(query, options);
  }

  @Get("deals")
  @Header("Cache-Control", "public, max-age=30, stale-while-revalidate=120")
  @ApiOperation({ summary: "List active flash-sale deals for storefront browsing." })
  listDeals(@Query() query: ProductQueryDto) {
    return this.storefrontService.listDeals(query);
  }

  @Get("contact")
  @Header("Cache-Control", "public, max-age=60, stale-while-revalidate=300")
  @ApiOperation({ summary: "Read public contact and support channel configuration." })
  getContactConfig() {
    return this.storefrontService.getContactConfig();
  }
}
