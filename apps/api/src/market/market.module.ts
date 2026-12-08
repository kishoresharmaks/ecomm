import { Module } from "@nestjs/common";
import { StorefrontCacheModule } from "../storefront/storefront-cache.module";
import { MarketController } from "./market.controller";
import { FxProviderService } from "./fx-provider.service";
import { MarketService } from "./market.service";

@Module({
  imports: [StorefrontCacheModule],
  controllers: [MarketController],
  providers: [FxProviderService, MarketService],
  exports: [FxProviderService, MarketService]
})
export class MarketModule {}
