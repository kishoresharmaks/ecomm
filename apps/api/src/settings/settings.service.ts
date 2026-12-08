import { BadRequestException, Inject, Injectable, Optional } from "@nestjs/common";
import { Prisma, SettingValueType } from "@indihub/database";
import type { RequestUser } from "../auth/types/indihub-request";
import {
  invalidateCachedPattern,
  loadCachedResource,
  LocalResponseCache,
} from "../common/cache/local-response-cache";
import { PrismaService } from "../prisma/prisma.service";
import { StorefrontCacheService } from "../storefront/storefront-cache.service";
import {
  MaintenanceScopeDto,
  SettingsQueryDto,
  UpsertCheckoutPlatformFeeDto,
  UpsertContactSettingsDto,
  UpsertDeliveryPartnerPayoutSettingsDto,
  UpsertEmailSettingDto,
  UpsertGstSettingsDto,
  UpsertMaintenanceSettingsDto,
  UpsertSeoAnalyticsSettingsDto,
  UpsertMapRoutingSettingsDto,
  UpsertReturnPolicySettingsDto,
  UpsertSettingDto,
} from "./dto/settings.dto";
import {
  adminContactConfig,
  contactSettingGroup,
  contactSettingKey,
  contactSettingsFromSetting,
  normalizeContactSettings,
} from "./contact-settings";
import {
  deliveryPartnerPayoutSettingGroup,
  deliveryPartnerPayoutSettingKeys,
  normalizeDeliveryPartnerPayoutSettings,
  readDeliveryPartnerPayoutSettings,
} from "./delivery-partner-payout-settings";
import {
  gstSettingGroup,
  gstSettingKeys,
  type GstSettings,
  normalizeGstSettings,
  readGstSettings,
} from "./gst-settings";
import {
  normalizeTypedSettingValue,
  readBooleanSetting,
  readNumberSetting,
} from "./setting-value-utils";
import {
  mapRoutingSettingGroup,
  mapRoutingSettingKeys,
  mapRoutingSettingsReadback,
  normalizeMapRoutingSettings,
  readMapRoutingSettings,
} from "./map-routing-settings";
import {
  normalizeReturnPolicySettings,
  readReturnPolicySettings,
  returnPolicySettingGroup,
  returnPolicySettingKeys,
} from "./return-policy-settings";
import { readStorefrontThemeSettings } from "./storefront-theme-settings";

const DEFAULT_EMAIL_SETTING_ID = "00000000-0000-0000-0000-000000000001";
const sensitiveSettingPatterns = [/secret/i, /key_secret/i, /api_key/i, /password/i, /token/i];
const checkoutPlatformFeeKeys = {
  enabled: "checkout.platform_fee.enabled",
  type: "checkout.platform_fee.type",
  valueBps: "checkout.platform_fee.value_bps",
  fixedPaise: "checkout.platform_fee.fixed_paise",
} as const;
const seoAnalyticsSettingGroup = "seo";
const seoAnalyticsSettingKeys = {
  googleAnalyticsId: "seo.google_analytics_id",
  googleSearchConsoleId: "seo.google_search_console_id",
  googleTagManagerId: "seo.google_tag_manager_id",
  googleAdsId: "seo.google_ads_id",
} as const;
export const chatSupportSettingKeys = {
  enabled: "support.chat.enabled",
} as const;
const maintenanceSettingGroup = "maintenance";
const maintenanceScopes = ["storefront", "seller", "delivery"] as const;
const maintenanceSettingKeys = Object.fromEntries(
  maintenanceScopes.map((scope) => [
    scope,
    {
      enabled: `maintenance.${scope}.enabled`,
      message: `maintenance.${scope}.message`,
      eta: `maintenance.${scope}.eta`,
    },
  ]),
) as Record<MaintenanceScope, { enabled: string; message: string; eta: string }>;
const allMaintenanceSettingKeys = maintenanceScopes.flatMap((scope) =>
  Object.values(maintenanceSettingKeys[scope]),
);
const defaultMaintenanceMessages: Record<MaintenanceScope, string> = {
  storefront: "We are updating the shopping experience. Please check back shortly.",
  seller: "Seller Center is under maintenance. Please check back shortly.",
  delivery: "Delivery Partner workspace is under maintenance. Please check back shortly.",
};

type CheckoutPlatformFeeType = "PERCENTAGE" | "FIXED" | "MANUAL";
type MaintenanceScope = (typeof maintenanceScopes)[number];
type SettingLike = {
  key: string;
  group: string;
  valueType: string;
  value: Prisma.JsonValue;
};
type EmailProviderConfig = {
  brevoApiKey?: string;
  resendApiKey?: string;
  sendgridApiKey?: string;
  smtpHost?: string;
  smtpPort?: number;
  smtpUsername?: string;
  smtpPassword?: string;
  smtpSecure?: boolean;
  smtpBridgeUrl?: string;
};
type EmailSettingLike = {
  id: string;
  provider: string;
  senderName: string;
  senderEmail: string;
  adminRecipients?: string | null;
  isEnabled: boolean;
  providerConfig?: Prisma.JsonValue | null;
  updatedAt?: Date;
};

@Injectable()
export class SettingsService {
  private readonly localCache = new LocalResponseCache(64);

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Optional() @Inject(StorefrontCacheService) private readonly cache?: StorefrontCacheService,
  ) {}

  private invalidateSettingsCache() {
    return invalidateCachedPattern(this.cache, this.localCache, "settings:*");
  }

  async listSettings(query: SettingsQueryDto) {
    const settings = await this.prisma.client.setting.findMany({
      where: {
        ...(query.group ? { group: query.group } : {}),
      },
      orderBy: [{ group: "asc" }, { key: "asc" }],
    });

    return settings.map((setting) => this.sanitizeSetting(setting));
  }

  getGstSettings() {
    return readGstSettings(this.prisma.client);
  }

  async upsertGstSettings(actor: RequestUser, dto: UpsertGstSettingsDto) {
    const normalized = normalizeGstSettings({
      platform: {
        legalName: dto.platform.legalName,
        gstin: dto.platform.gstin,
        stateCode: dto.platform.stateCode,
        address: {
          line1: dto.platform.address.line1,
          line2: dto.platform.address.line2 ?? "",
          city: dto.platform.address.city,
          state: dto.platform.address.state,
          postalCode: dto.platform.address.postalCode,
          country: "India",
        },
        serviceSacCode: dto.platform.serviceSacCode,
        serviceDescription: dto.platform.serviceDescription,
      },
      eInvoice: dto.eInvoice,
      eWayBill: dto.eWayBill,
    });

    if (normalized.platform.gstin.slice(0, 2) !== normalized.platform.stateCode) {
      throw new BadRequestException(
        "Platform GSTIN state prefix must match the GST state code.",
      );
    }

    const writes = [
      this.settingWrite(
        gstSettingKeys.legalName,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.platform.legalName,
      ),
      this.settingWrite(
        gstSettingKeys.gstin,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.platform.gstin,
      ),
      this.settingWrite(
        gstSettingKeys.stateCode,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.platform.stateCode,
      ),
      this.settingWrite(
        gstSettingKeys.address,
        gstSettingGroup,
        SettingValueType.JSON,
        normalized.platform.address as Prisma.InputJsonObject,
      ),
      this.settingWrite(
        gstSettingKeys.serviceSacCode,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.platform.serviceSacCode,
      ),
      this.settingWrite(
        gstSettingKeys.serviceDescription,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.platform.serviceDescription,
      ),
      this.settingWrite(
        gstSettingKeys.eInvoiceEnabled,
        gstSettingGroup,
        SettingValueType.BOOLEAN,
        normalized.eInvoice.enabled,
      ),
      this.settingWrite(
        gstSettingKeys.eInvoiceProvider,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.eInvoice.provider,
      ),
      this.settingWrite(
        gstSettingKeys.eWayBillEnabled,
        gstSettingGroup,
        SettingValueType.BOOLEAN,
        normalized.eWayBill.enabled,
      ),
      this.settingWrite(
        gstSettingKeys.eWayBillProvider,
        gstSettingGroup,
        SettingValueType.STRING,
        normalized.eWayBill.provider,
      ),
      this.settingWrite(
        gstSettingKeys.eWayBillThresholdPaise,
        gstSettingGroup,
        SettingValueType.NUMBER,
        normalized.eWayBill.thresholdPaise,
      ),
    ];

    return this.prisma.client.$transaction(async (tx) => {
      const before = await readGstSettings(tx);

      for (const write of writes) {
        await tx.setting.upsert({
          where: { key: write.key },
          update: {
            group: write.group,
            value: write.value,
            valueType: write.valueType,
          },
          create: write,
        });
      }

      const after = await readGstSettings(tx);
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.gst.updated",
          entityType: "gst_settings",
          oldValue: this.gstAuditValue(before),
          newValue: this.gstAuditValue(after),
        },
      });

      return after;
    });
  }

  async getCheckoutPlatformFee() {
    const settings = await this.prisma.client.setting.findMany({
      where: {
        key: {
          in: Object.values(checkoutPlatformFeeKeys),
        },
      },
    });

    return this.checkoutPlatformFeeAuditValue(settings);
  }

  async getReturnPolicySettings() {
    return readReturnPolicySettings(this.prisma.client);
  }

  async getDeliveryPartnerPayoutSettings() {
    return readDeliveryPartnerPayoutSettings(this.prisma.client);
  }

  async getMapRoutingSettings() {
    const settings = await readMapRoutingSettings(this.prisma.client);
    return mapRoutingSettingsReadback(settings);
  }

  async getContactSettings() {
    return loadCachedResource(
      this.cache,
      this.localCache,
      "settings:contact",
      { ttlMs: 60_000, staleWhileRevalidateMs: 300_000 },
      async () => {
        const setting = await this.prisma.client.setting.findUnique({
          where: { key: contactSettingKey },
        });

        return adminContactConfig(contactSettingsFromSetting(setting));
      },
    );
  }

  async getChatSupportConfig() {
    return loadCachedResource(
      this.cache,
      this.localCache,
      "settings:chat-support",
      { ttlMs: 60_000, staleWhileRevalidateMs: 300_000 },
      async () => {
        const setting = await this.prisma.client.setting.findUnique({
          where: { key: chatSupportSettingKeys.enabled },
        });
        return {
          enabled: this.booleanSetting(setting?.value, true),
        };
      },
    );
  }

  async getMaintenanceSettings() {
    return loadCachedResource(
      this.cache,
      this.localCache,
      "settings:maintenance",
      { ttlMs: 10_000, staleWhileRevalidateMs: 20_000 },
      async () => {
        const settings = await this.prisma.client.setting.findMany({
          where: {
            key: {
              in: allMaintenanceSettingKeys,
            },
          },
        });

        return this.maintenanceReadback(settings);
      },
    );
  }

  async getSeoSettings() {
    return loadCachedResource(
      this.cache,
      this.localCache,
      "settings:seo",
      { ttlMs: 60_000, staleWhileRevalidateMs: 300_000 },
      async () => {
        const settings = await this.prisma.client.setting.findMany({
          where: {
            key: {
              in: Object.values(seoAnalyticsSettingKeys),
            },
          },
        });

        return this.seoAnalyticsReadback(settings);
      },
    );
  }

  async getThemeSettings() {
    return loadCachedResource(
      this.cache,
      this.localCache,
      "settings:theme",
      { ttlMs: 60_000, staleWhileRevalidateMs: 300_000 },
      () => readStorefrontThemeSettings(this.prisma.client),
    );
  }

  async upsertSeoAnalyticsSettings(actor: RequestUser, dto: UpsertSeoAnalyticsSettingsDto) {
    const normalized = {
      googleAnalyticsId: this.normalizedGoogleId(dto.googleAnalyticsId, /^G-[A-Z0-9]+$/i),
      googleSearchConsoleId: dto.googleSearchConsoleId?.trim() ?? "",
      googleTagManagerId: this.normalizedGoogleId(dto.googleTagManagerId, /^GTM-[A-Z0-9]+$/i),
      googleAdsId: this.normalizedGoogleId(dto.googleAdsId, /^AW-[0-9]+$/i),
    };

    const writes = Object.entries(seoAnalyticsSettingKeys).map(([field, key]) =>
      this.settingWrite(
        key,
        seoAnalyticsSettingGroup,
        SettingValueType.STRING,
        normalized[field as keyof typeof normalized],
      ),
    );

    const settings = await this.prisma.client.$transaction(async (tx) => {
      const before = await tx.setting.findMany({
        where: { key: { in: Object.values(seoAnalyticsSettingKeys) } },
      });
      const updatedSettings = [];

      for (const write of writes) {
        updatedSettings.push(
          await tx.setting.upsert({
            where: { key: write.key },
            update: {
              value: write.value,
              valueType: write.valueType,
              group: write.group,
            },
            create: write,
          }),
        );
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.seo_analytics.updated",
          entityType: "seo_analytics_settings",
          oldValue: this.seoAnalyticsReadback(before),
          newValue: normalized,
        },
      });

      return updatedSettings;
    });

    await this.invalidateSettingsCache();
    return this.seoAnalyticsReadback(settings);
  }

  async upsertSetting(actor: RequestUser, key: string, dto: UpsertSettingDto) {
    const existing = await this.prisma.client.setting.findUnique({ where: { key } });
    const value = dto.value as Prisma.InputJsonValue;
    const setting = await this.prisma.client.setting.upsert({
      where: { key },
      update: {
        value,
        valueType: dto.valueType,
        group: dto.group,
      },
      create: {
        key,
        value,
        valueType: dto.valueType,
        group: dto.group,
      },
    });

    await this.prisma.client.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: existing ? "settings.updated" : "settings.created",
        entityType: "setting",
        entityId: setting.id,
        ...(existing ? { oldValue: this.settingAuditValue(existing) } : {}),
        newValue: this.settingAuditValue(setting),
      },
    });

    await this.invalidateSettingsCache();
    return this.sanitizeSetting(setting);
  }

  async upsertCheckoutPlatformFee(actor: RequestUser, dto: UpsertCheckoutPlatformFeeDto) {
    const normalized = {
      enabled: dto.enabled,
      type: dto.type,
      valueBps: this.nonNegativeInt(dto.valueBps),
      fixedPaise: this.nonNegativeInt(dto.fixedPaise),
    };
    const writes = [
      this.settingWrite(
        checkoutPlatformFeeKeys.enabled,
        "checkout",
        SettingValueType.BOOLEAN,
        normalized.enabled,
      ),
      this.settingWrite(
        checkoutPlatformFeeKeys.type,
        "checkout",
        SettingValueType.STRING,
        normalized.type,
      ),
      this.settingWrite(
        checkoutPlatformFeeKeys.valueBps,
        "checkout",
        SettingValueType.NUMBER,
        normalized.valueBps,
      ),
      this.settingWrite(
        checkoutPlatformFeeKeys.fixedPaise,
        "checkout",
        SettingValueType.NUMBER,
        normalized.fixedPaise,
      ),
    ];

    const settings = await this.prisma.client.$transaction(async (tx) => {
      const before = await tx.setting.findMany({
        where: {
          key: {
            in: Object.values(checkoutPlatformFeeKeys),
          },
        },
      });
      const updatedSettings = [];

      for (const write of writes) {
        const setting = await tx.setting.upsert({
          where: { key: write.key },
          update: {
            value: write.value,
            valueType: write.valueType,
            group: write.group,
          },
          create: write,
        });
        updatedSettings.push(setting);
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.checkout_platform_fee.updated",
          entityType: "checkout_platform_fee",
          oldValue: this.checkoutPlatformFeeAuditValue(before),
          newValue: {
            enabled: normalized.enabled,
            type: normalized.type,
            valueBps: normalized.valueBps,
            fixedPaise: normalized.fixedPaise,
          },
        },
      });

      return updatedSettings;
    });

    return {
      ...normalized,
      settings: settings.map((setting) => this.sanitizeSetting(setting)),
    };
  }

  async upsertReturnPolicySettings(actor: RequestUser, dto: UpsertReturnPolicySettingsDto) {
    const normalized = normalizeReturnPolicySettings(dto);
    const writes = [
      this.settingWrite(
        returnPolicySettingKeys.returnWindowDays,
        returnPolicySettingGroup,
        SettingValueType.NUMBER,
        normalized.returnWindowDays,
      ),
      this.settingWrite(
        returnPolicySettingKeys.replacementWindowDays,
        returnPolicySettingGroup,
        SettingValueType.NUMBER,
        normalized.replacementWindowDays,
      ),
    ];

    await this.prisma.client.$transaction(async (tx) => {
      const before = await readReturnPolicySettings(tx);
      for (const write of writes) {
        await tx.setting.upsert({
          where: { key: write.key },
          update: {
            group: write.group,
            value: write.value,
            valueType: write.valueType,
          },
          create: write,
        });
      }
      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.return_policy.updated",
          entityType: "return_policy_settings",
          oldValue: before,
          newValue: normalized,
        },
      });
    });

    return normalized;
  }

  async upsertDeliveryPartnerPayoutSettings(
    actor: RequestUser,
    dto: UpsertDeliveryPartnerPayoutSettingsDto,
  ) {
    const normalized = {
      minimumPerOrderPaise: this.nonNegativeInt(dto.minimumPerOrderPaise),
      includedDistanceKm: this.nonNegativeInt(dto.includedDistanceKm),
      basePayPaise: this.nonNegativeInt(dto.basePayPaise),
      perKmPaise: this.nonNegativeInt(dto.perKmPaise),
      codBonusPaise: this.nonNegativeInt(dto.codBonusPaise),
      reversePickupBasePayPaise: this.nonNegativeInt(dto.reversePickupBasePayPaise),
      reversePickupCostBearer: dto.reversePickupCostBearer,
      minimumWalletPayoutPaise: this.nonNegativeInt(dto.minimumWalletPayoutPaise),
      requestsEnabled: dto.requestsEnabled,
      freeDeliveryPlatformSubsidyEnabled: dto.freeDeliveryPlatformSubsidyEnabled,
    };
    const writes = [
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.minimumPerOrderPaise,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.minimumPerOrderPaise,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.includedDistanceKm,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.includedDistanceKm,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.basePayPaise,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.basePayPaise,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.perKmPaise,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.perKmPaise,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.codBonusPaise,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.codBonusPaise,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.reversePickupBasePayPaise,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.reversePickupBasePayPaise,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.reversePickupCostBearer,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.STRING,
        normalized.reversePickupCostBearer,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.minimumWalletPayoutPaise,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.NUMBER,
        normalized.minimumWalletPayoutPaise,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.requestsEnabled,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.BOOLEAN,
        normalized.requestsEnabled,
      ),
      this.settingWrite(
        deliveryPartnerPayoutSettingKeys.freeDeliveryPlatformSubsidyEnabled,
        deliveryPartnerPayoutSettingGroup,
        SettingValueType.BOOLEAN,
        normalized.freeDeliveryPlatformSubsidyEnabled,
      ),
    ];

    const settings = await this.prisma.client.$transaction(async (tx) => {
      const before = await tx.setting.findMany({
        where: {
          key: {
            in: Object.values(deliveryPartnerPayoutSettingKeys),
          },
        },
      });
      const updatedSettings = [];

      for (const write of writes) {
        const setting = await tx.setting.upsert({
          where: { key: write.key },
          update: {
            value: write.value,
            valueType: write.valueType,
            group: write.group,
          },
          create: write,
        });
        updatedSettings.push(setting);
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.delivery_partner_payouts.updated",
          entityType: "delivery_partner_payout_settings",
          oldValue: normalizeDeliveryPartnerPayoutSettings(before),
          newValue: normalized,
        },
      });

      return updatedSettings;
    });

    return {
      ...normalized,
      settings: settings.map((setting) => this.sanitizeSetting(setting)),
    };
  }

  async upsertMapRoutingSettings(actor: RequestUser, dto: UpsertMapRoutingSettingsDto) {
    const existingSettings = await this.prisma.client.setting.findMany({
      where: {
        key: {
          in: Object.values(mapRoutingSettingKeys),
        },
      },
    });
    const existing = normalizeMapRoutingSettings(existingSettings);
    const normalized = {
      enabled: dto.enabled,
      provider: dto.provider,
      googleApiToken: this.nextSecretValue(dto.googleApiToken, existing.googleApiToken),
      googleTravelMode: dto.googleTravelMode,
      mapboxAccessToken: this.nextSecretValue(
        dto.mapboxAccessToken,
        existing.mapboxAccessToken,
      ),
      mapboxProfile: dto.mapboxProfile,
      fallbackToHaversine: dto.fallbackToHaversine,
    };
    const writes = [
      this.settingWrite(
        mapRoutingSettingKeys.enabled,
        mapRoutingSettingGroup,
        SettingValueType.BOOLEAN,
        normalized.enabled,
      ),
      this.settingWrite(
        mapRoutingSettingKeys.provider,
        mapRoutingSettingGroup,
        SettingValueType.STRING,
        normalized.provider,
      ),
      this.settingWrite(
        mapRoutingSettingKeys.googleApiToken,
        mapRoutingSettingGroup,
        SettingValueType.STRING,
        normalized.googleApiToken,
      ),
      this.settingWrite(
        mapRoutingSettingKeys.googleTravelMode,
        mapRoutingSettingGroup,
        SettingValueType.STRING,
        normalized.googleTravelMode,
      ),
      this.settingWrite(
        mapRoutingSettingKeys.mapboxAccessToken,
        mapRoutingSettingGroup,
        SettingValueType.STRING,
        normalized.mapboxAccessToken,
      ),
      this.settingWrite(
        mapRoutingSettingKeys.mapboxProfile,
        mapRoutingSettingGroup,
        SettingValueType.STRING,
        normalized.mapboxProfile,
      ),
      this.settingWrite(
        mapRoutingSettingKeys.fallbackToHaversine,
        mapRoutingSettingGroup,
        SettingValueType.BOOLEAN,
        normalized.fallbackToHaversine,
      ),
    ];

    const settings = await this.prisma.client.$transaction(async (tx) => {
      const before = await tx.setting.findMany({
        where: {
          key: {
            in: Object.values(mapRoutingSettingKeys),
          },
        },
      });
      const updatedSettings = [];

      for (const write of writes) {
        const setting = await tx.setting.upsert({
          where: { key: write.key },
          update: {
            value: write.value,
            valueType: write.valueType,
            group: write.group,
          },
          create: write,
        });
        updatedSettings.push(setting);
      }

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.map_routing.updated",
          entityType: "map_routing_settings",
          oldValue: mapRoutingSettingsReadback(normalizeMapRoutingSettings(before)),
          newValue: mapRoutingSettingsReadback(normalized),
        },
      });

      return updatedSettings;
    });

    return {
      ...mapRoutingSettingsReadback(normalized),
      settings: settings.map((setting) => this.sanitizeSetting(setting)),
    };
  }

  async upsertContactSettings(actor: RequestUser, dto: UpsertContactSettingsDto) {
    const existing = await this.prisma.client.setting.findUnique({
      where: { key: contactSettingKey },
    });
    const previous = contactSettingsFromSetting(existing);
    const normalized = normalizeContactSettings({
      ...previous,
      ...dto,
    });

    const setting = await this.prisma.client.setting.upsert({
      where: { key: contactSettingKey },
      update: {
        group: contactSettingGroup,
        valueType: SettingValueType.JSON,
        value: normalized as Prisma.InputJsonObject,
      },
      create: {
        key: contactSettingKey,
        group: contactSettingGroup,
        valueType: SettingValueType.JSON,
        value: normalized as Prisma.InputJsonObject,
      },
    });

    await this.prisma.client.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: "settings.contact.updated",
        entityType: "contact_settings",
        entityId: setting.id,
        oldValue: previous as Prisma.InputJsonObject,
        newValue: normalized as Prisma.InputJsonObject,
      },
    });

    await this.invalidateSettingsCache();
    return adminContactConfig(normalized);
  }

  async upsertMaintenanceSettings(actor: RequestUser, dto: UpsertMaintenanceSettingsDto) {
    const seenScopes = new Set<MaintenanceScope>();
    const normalized = dto.scopes.map((scopeDto) => this.normalizeMaintenanceScope(scopeDto));

    for (const scope of normalized) {
      if (seenScopes.has(scope.scope)) {
        throw new BadRequestException(`Duplicate maintenance scope: ${scope.scope}.`);
      }
      seenScopes.add(scope.scope);
    }

    const writes = normalized.flatMap((scope) => {
      const keys = maintenanceSettingKeys[scope.scope];
      return [
        this.settingWrite(keys.enabled, maintenanceSettingGroup, SettingValueType.BOOLEAN, scope.enabled),
        this.settingWrite(keys.message, maintenanceSettingGroup, SettingValueType.STRING, scope.message),
        this.settingWrite(keys.eta, maintenanceSettingGroup, SettingValueType.STRING, scope.eta),
      ];
    });

    const updatedSettings = await this.prisma.client.$transaction(async (tx) => {
      const before = await tx.setting.findMany({
        where: {
          key: {
            in: allMaintenanceSettingKeys,
          },
        },
      });

      for (const write of writes) {
        await tx.setting.upsert({
          where: { key: write.key },
          update: {
            value: write.value,
            valueType: write.valueType,
            group: write.group,
          },
          create: write,
        });
      }

      const after = await tx.setting.findMany({
        where: {
          key: {
            in: allMaintenanceSettingKeys,
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: "settings.maintenance.updated",
          entityType: "maintenance_settings",
          oldValue: { scopes: this.maintenanceReadback(before) },
          newValue: { scopes: this.maintenanceReadback(after) },
        },
      });

      return after;
    });

    await this.invalidateSettingsCache();
    return this.maintenanceReadback(updatedSettings);
  }

  async getEmailSetting() {
    const setting = await this.ensureEmailSetting();
    return this.emailSettingReadback(setting);
  }

  private ensureEmailSetting() {
    return this.prisma.client.emailSetting.upsert({
      where: { id: DEFAULT_EMAIL_SETTING_ID },
      update: {},
      create: {
        id: DEFAULT_EMAIL_SETTING_ID,
        provider: "smtp",
        senderName: "1HandIndia",
        senderEmail: "no-reply@example.com",
        adminRecipients: null,
        isEnabled: false,
        providerConfig: {},
      },
    });
  }

  async upsertEmailSetting(actor: RequestUser, dto: UpsertEmailSettingDto) {
    const existing = await this.ensureEmailSetting();
    const provider = dto.provider.toLowerCase();
    const providerConfig = this.normalizeEmailProviderConfig(
      dto.providerConfig,
      this.emailProviderConfig(existing.providerConfig),
    );
    const adminRecipients = this.normalizeEmailRecipients(
      dto.adminRecipients,
      existing.adminRecipients,
    );
    this.assertEmailProviderConfig(provider, dto.isEnabled ?? false, providerConfig);

    const setting = await this.prisma.client.emailSetting.update({
      where: { id: DEFAULT_EMAIL_SETTING_ID },
      data: {
        provider,
        senderName: dto.senderName,
        senderEmail: dto.senderEmail,
        adminRecipients,
        isEnabled: dto.isEnabled ?? false,
        providerConfig: providerConfig as Prisma.InputJsonObject,
      },
    });

    await this.prisma.client.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: "settings.email.updated",
        entityType: "email_setting",
        entityId: setting.id,
        oldValue: this.emailSettingAuditValue(existing),
        newValue: this.emailSettingAuditValue(setting),
      },
    });

    return this.emailSettingReadback(setting);
  }

  private settingAuditValue(setting: {
    key: string;
    group: string;
    valueType: string;
    value: Prisma.JsonValue;
  }): Prisma.InputJsonObject {
    return {
      key: setting.key,
      group: setting.group,
      valueType: setting.valueType,
      value: this.isSensitiveSettingKey(setting.key)
        ? "[secret configured]"
        : (setting.value as Prisma.InputJsonValue),
    };
  }

  private seoAnalyticsReadback(settings: SettingLike[]) {
    const values = new Map(
      settings.map((setting) => [
        setting.key,
        typeof setting.value === "string" ? setting.value.trim() : "",
      ]),
    );
    const rawAnalyticsId = values.get(seoAnalyticsSettingKeys.googleAnalyticsId) ?? "";
    const rawTagManagerId = values.get(seoAnalyticsSettingKeys.googleTagManagerId) ?? "";
    const explicitAdsId = values.get(seoAnalyticsSettingKeys.googleAdsId) ?? "";
    const legacyAdsId = [rawAnalyticsId, rawTagManagerId].find((value) => /^AW-[0-9]+$/i.test(value));

    return {
      googleAnalyticsId: /^G-[A-Z0-9]+$/i.test(rawAnalyticsId) ? rawAnalyticsId.toUpperCase() : "",
      googleSearchConsoleId: values.get(seoAnalyticsSettingKeys.googleSearchConsoleId) ?? "",
      googleTagManagerId: /^GTM-[A-Z0-9]+$/i.test(rawTagManagerId) ? rawTagManagerId.toUpperCase() : "",
      googleAdsId: /^AW-[0-9]+$/i.test(explicitAdsId)
        ? explicitAdsId.toUpperCase()
        : legacyAdsId?.toUpperCase() ?? "",
    };
  }

  private normalizedGoogleId(value: string | undefined, pattern: RegExp) {
    const normalized = value?.trim().toUpperCase() ?? "";
    return pattern.test(normalized) ? normalized : "";
  }

  private checkoutPlatformFeeAuditValue(settings: SettingLike[]): Prisma.InputJsonObject {
    const settingMap = new Map(settings.map((setting) => [setting.key, setting.value]));

    return {
      enabled: this.booleanSetting(settingMap.get(checkoutPlatformFeeKeys.enabled), false),
      type: this.platformFeeType(settingMap.get(checkoutPlatformFeeKeys.type)),
      valueBps: this.numberSetting(settingMap.get(checkoutPlatformFeeKeys.valueBps), 0),
      fixedPaise: this.numberSetting(settingMap.get(checkoutPlatformFeeKeys.fixedPaise), 0),
    };
  }

  private maintenanceReadback(settings: SettingLike[]) {
    const settingMap = new Map(settings.map((setting) => [setting.key, setting.value]));

    return maintenanceScopes.map((scope) => {
      const keys = maintenanceSettingKeys[scope];
      const defaultMessage = defaultMaintenanceMessages[scope];
      return {
        scope,
        enabled: this.booleanSetting(settingMap.get(keys.enabled), false),
        message: this.publicTextSetting(settingMap.get(keys.message), defaultMessage, 240),
        eta: this.publicTextSetting(settingMap.get(keys.eta), "", 160),
      };
    });
  }

  private normalizeMaintenanceScope(input: MaintenanceScopeDto) {
    return {
      scope: input.scope,
      enabled: input.enabled,
      message: this.trimPublicText(input.message, 240, defaultMaintenanceMessages[input.scope]),
      eta: this.trimPublicText(input.eta, 160, ""),
    };
  }

  private publicTextSetting(value: Prisma.JsonValue | undefined, fallback: string, maxLength: number) {
    if (typeof value !== "string") {
      return fallback;
    }

    return this.trimPublicText(value, maxLength, fallback);
  }

  private trimPublicText(value: string | undefined, maxLength: number, fallback: string) {
    const trimmed = value?.trim() ?? "";
    return (trimmed || fallback).slice(0, maxLength);
  }

  private sanitizeSetting<
    T extends { key: string; value: Prisma.JsonValue; valueType: SettingValueType | string },
  >(setting: T) {
    if (!this.isSensitiveSettingKey(setting.key)) {
      return {
        ...setting,
        value: normalizeTypedSettingValue(setting.valueType, setting.value),
      };
    }

    return {
      ...setting,
      value: typeof setting.value === "string" && setting.value ? "[secret configured]" : "",
    };
  }

  private isSensitiveSettingKey(key: string) {
    return sensitiveSettingPatterns.some((pattern) => pattern.test(key));
  }

  private settingWrite(
    key: string,
    group: string,
    valueType: SettingValueType,
    value: Prisma.InputJsonValue,
  ) {
    return {
      key,
      group,
      valueType,
      value,
    };
  }

  private booleanSetting(value: Prisma.JsonValue | undefined, fallback: boolean) {
    return readBooleanSetting(value, fallback);
  }

  private numberSetting(value: Prisma.JsonValue | undefined, fallback: number) {
    return readNumberSetting(value, fallback);
  }

  private platformFeeType(value: Prisma.JsonValue | undefined): CheckoutPlatformFeeType {
    return value === "PERCENTAGE" || value === "FIXED" || value === "MANUAL" ? value : "PERCENTAGE";
  }

  private nonNegativeInt(value: number) {
    return Math.max(0, Math.round(value));
  }

  private nextSecretValue(next: string | undefined, existing: string) {
    if (next === undefined) {
      return existing;
    }

    const trimmed = next.trim();
    if (!trimmed || trimmed === "[secret configured]" || /^\*+$/.test(trimmed)) {
      return existing;
    }

    return trimmed;
  }

  private emailProviderConfig(value: Prisma.JsonValue | null | undefined): EmailProviderConfig {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }

    const input = value as Record<string, unknown>;
    const config: EmailProviderConfig = {};
    const brevoApiKey = this.secretValue(input.brevoApiKey);
    const resendApiKey = this.secretValue(input.resendApiKey);
    const sendgridApiKey = this.secretValue(input.sendgridApiKey);
    const smtpHost = this.trimmedString(input.smtpHost);
    const smtpPort = this.portValue(input.smtpPort);
    const smtpUsername = this.trimmedString(input.smtpUsername);
    const smtpPassword = this.secretValue(input.smtpPassword);
    const smtpSecure = this.booleanValue(input.smtpSecure);
    const smtpBridgeUrl = this.safeUrlValue(input.smtpBridgeUrl);

    if (brevoApiKey) {
      config.brevoApiKey = brevoApiKey;
    }

    if (resendApiKey) {
      config.resendApiKey = resendApiKey;
    }

    if (sendgridApiKey) {
      config.sendgridApiKey = sendgridApiKey;
    }

    if (smtpHost) {
      config.smtpHost = smtpHost;
    }

    if (smtpPort) {
      config.smtpPort = smtpPort;
    }

    if (smtpUsername) {
      config.smtpUsername = smtpUsername;
    }

    if (smtpPassword) {
      config.smtpPassword = smtpPassword;
    }

    if (smtpSecure !== undefined) {
      config.smtpSecure = smtpSecure;
    }

    if (smtpBridgeUrl) {
      config.smtpBridgeUrl = smtpBridgeUrl;
    }

    return config;
  }

  private normalizeEmailProviderConfig(
    input: UpsertEmailSettingDto["providerConfig"],
    existing: EmailProviderConfig,
  ): EmailProviderConfig {
    const next: EmailProviderConfig = { ...existing };

    this.assignSecret(next, "brevoApiKey", input?.brevoApiKey);
    this.assignSecret(next, "resendApiKey", input?.resendApiKey);
    this.assignSecret(next, "sendgridApiKey", input?.sendgridApiKey);
    this.assignSecret(next, "smtpPassword", input?.smtpPassword);

    if (input?.smtpHost !== undefined) {
      const host = this.trimmedString(input.smtpHost);
      if (host) {
        next.smtpHost = host;
      } else {
        delete next.smtpHost;
      }
    }

    if (input?.smtpPort !== undefined) {
      const port = this.portValue(input.smtpPort);
      if (port) {
        next.smtpPort = port;
      } else {
        delete next.smtpPort;
      }
    }

    if (input?.smtpUsername !== undefined) {
      const username = this.trimmedString(input.smtpUsername);
      if (username) {
        next.smtpUsername = username;
      } else {
        delete next.smtpUsername;
      }
    }

    if (input?.smtpSecure !== undefined) {
      next.smtpSecure = Boolean(input.smtpSecure);
    }

    if (input?.smtpBridgeUrl !== undefined) {
      const url = this.safeUrlValue(input.smtpBridgeUrl);
      if (url) {
        next.smtpBridgeUrl = url;
      } else {
        delete next.smtpBridgeUrl;
      }
    }

    return next;
  }

  private assignSecret(
    target: EmailProviderConfig,
    key: keyof Pick<
      EmailProviderConfig,
      "brevoApiKey" | "resendApiKey" | "sendgridApiKey" | "smtpPassword"
    >,
    value: string | undefined,
  ) {
    if (value === undefined) {
      return;
    }

    const secret = value.trim();
    if (secret && secret !== "[secret configured]" && !/^\*+$/.test(secret)) {
      target[key] = secret;
    }
  }

  private assertEmailProviderConfig(
    provider: string,
    isEnabled: boolean,
    config: EmailProviderConfig,
  ) {
    if (!isEnabled) {
      return;
    }

    if (provider === "smtp" && !config.smtpBridgeUrl && (!config.smtpHost || !config.smtpPort)) {
      throw new BadRequestException(
        "SMTP host and port, or SMTP bridge URL, are required before enabling SMTP email sending.",
      );
    }

    if (provider === "brevo" && !config.brevoApiKey) {
      throw new BadRequestException(
        "Brevo API key is required before enabling Brevo email sending.",
      );
    }

    if (provider === "resend" && !config.resendApiKey) {
      throw new BadRequestException(
        "Resend API key is required before enabling Resend email sending.",
      );
    }

    if (provider === "sendgrid" && !config.sendgridApiKey) {
      throw new BadRequestException(
        "SendGrid API key is required before enabling SendGrid email sending.",
      );
    }
  }

  private emailSettingReadback<T extends EmailSettingLike>(setting: T) {
    const config = this.emailProviderConfig(setting.providerConfig);

    return {
      ...setting,
      adminRecipients: setting.adminRecipients ?? "",
      providerConfig: {
        brevoApiKey: "",
        brevoApiKeyConfigured: Boolean(config.brevoApiKey),
        resendApiKey: "",
        resendApiKeyConfigured: Boolean(config.resendApiKey),
        sendgridApiKey: "",
        sendgridApiKeyConfigured: Boolean(config.sendgridApiKey),
        smtpHost: config.smtpHost ?? "",
        smtpPort: config.smtpPort ?? 587,
        smtpUsername: config.smtpUsername ?? "",
        smtpPassword: "",
        smtpPasswordConfigured: Boolean(config.smtpPassword),
        smtpSecure: config.smtpSecure ?? false,
        smtpBridgeUrl: config.smtpBridgeUrl ?? "",
      },
    };
  }

  private gstAuditValue(settings: GstSettings): Prisma.InputJsonObject {
    return {
      platform: {
        legalName: settings.platform.legalName,
        gstin: settings.platform.gstin,
        stateCode: settings.platform.stateCode,
        address: { ...settings.platform.address },
        serviceSacCode: settings.platform.serviceSacCode,
        serviceDescription: settings.platform.serviceDescription,
      },
      eInvoice: { ...settings.eInvoice },
      eWayBill: { ...settings.eWayBill },
    };
  }

  private emailSettingAuditValue(setting: EmailSettingLike): Prisma.InputJsonObject {
    const config = this.emailProviderConfig(setting.providerConfig);

    return {
      provider: setting.provider,
      senderName: setting.senderName,
      senderEmail: setting.senderEmail,
      isEnabled: setting.isEnabled,
      adminRecipientCount: this.emailRecipientCount(setting.adminRecipients),
      providerConfig: {
        brevoApiKeyConfigured: Boolean(config.brevoApiKey),
        resendApiKeyConfigured: Boolean(config.resendApiKey),
        sendgridApiKeyConfigured: Boolean(config.sendgridApiKey),
        smtpHostConfigured: Boolean(config.smtpHost),
        smtpPortConfigured: Boolean(config.smtpPort),
        smtpUsernameConfigured: Boolean(config.smtpUsername),
        smtpPasswordConfigured: Boolean(config.smtpPassword),
        smtpSecure: Boolean(config.smtpSecure),
        smtpBridgeUrlConfigured: Boolean(config.smtpBridgeUrl),
      },
    };
  }

  private normalizeEmailRecipients(value: string | undefined, existing: string | null | undefined) {
    if (value === undefined) {
      return existing ?? null;
    }

    const recipients = value
      .split(/[\n,]/)
      .map((recipient) => recipient.trim().toLowerCase())
      .filter(Boolean);
    const uniqueRecipients = [...new Set(recipients)];
    const invalidRecipient = uniqueRecipients.find(
      (recipient) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient),
    );

    if (invalidRecipient) {
      throw new BadRequestException(`Invalid admin alert recipient: ${invalidRecipient}.`);
    }

    return uniqueRecipients.length ? uniqueRecipients.join(", ") : null;
  }

  private emailRecipientCount(value: string | null | undefined) {
    return value
      ? value
          .split(/[\n,]/)
          .map((recipient) => recipient.trim())
          .filter(Boolean).length
      : 0;
  }

  private secretValue(value: unknown) {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }

  private trimmedString(value: unknown) {
    return typeof value === "string" && value.trim() ? value.trim() : undefined;
  }

  private portValue(value: unknown) {
    const port =
      typeof value === "number"
        ? value
        : typeof value === "string" && value.trim()
          ? Number(value)
          : Number.NaN;

    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      return undefined;
    }

    return port;
  }

  private booleanValue(value: unknown) {
    if (typeof value === "boolean") {
      return value;
    }

    if (typeof value === "string") {
      if (value.toLowerCase() === "true") {
        return true;
      }

      if (value.toLowerCase() === "false") {
        return false;
      }
    }

    return undefined;
  }

  private safeUrlValue(value: unknown) {
    if (typeof value !== "string") {
      return undefined;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      return undefined;
    }

    try {
      const url = new URL(trimmed);
      return url.protocol === "http:" || url.protocol === "https:" ? trimmed : undefined;
    } catch {
      return undefined;
    }
  }
}
