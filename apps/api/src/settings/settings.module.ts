import { Module } from "@nestjs/common";
import { StorefrontCacheModule } from "../storefront/storefront-cache.module";
import { PublicSettingsController, SettingsController } from "./settings.controller";
import { SettingsService } from "./settings.service";

@Module({
  imports: [StorefrontCacheModule],
  controllers: [SettingsController, PublicSettingsController],
  providers: [SettingsService],
  exports: [SettingsService]
})
export class SettingsModule {}
