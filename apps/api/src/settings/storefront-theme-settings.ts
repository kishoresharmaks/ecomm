import { Prisma } from "@indihub/database";

export const storefrontPdpThemeSettingKey = "storefront.pdp.theme" as const;
export const storefrontStoreThemeSettingKey = "storefront.store.theme" as const;
/** @deprecated Kept for backwards compatibility */
export const storefrontThemeSettingKey = storefrontPdpThemeSettingKey;
export const storefrontThemeSettingGroup = "storefront" as const;

export type StorefrontPdpTheme = "V1" | "V2";
export type StorefrontStoreTheme = "V1" | "V2";

export type StorefrontThemeSettings = {
  pdpTheme: StorefrontPdpTheme;
  storeTheme: StorefrontStoreTheme;
};

export const defaultStorefrontThemeSettings: StorefrontThemeSettings = {
  pdpTheme: "V1",
  storeTheme: "V1",
} as const;

type SettingReader = {
  setting: {
    findUnique(args: Prisma.SettingFindUniqueArgs): Promise<{ key: string; value: Prisma.JsonValue } | null>;
  };
};

function parseThemeValue(val: Prisma.JsonValue | undefined | null): "V1" | "V2" {
  if (val === null || val === undefined) {
    return "V1";
  }
  const raw = typeof val === "string" ? val.trim().toUpperCase() : String(val).trim().toUpperCase();
  return raw === "V2" || raw === '"V2"' ? "V2" : "V1";
}

export async function readStorefrontThemeSettings(client: SettingReader): Promise<StorefrontThemeSettings> {
  const [pdpSetting, storeSetting] = await Promise.all([
    client.setting.findUnique({
      where: { key: storefrontPdpThemeSettingKey },
    }),
    client.setting.findUnique({
      where: { key: storefrontStoreThemeSettingKey },
    }),
  ]);

  return {
    pdpTheme: parseThemeValue(pdpSetting?.value),
    storeTheme: parseThemeValue(storeSetting?.value),
  };
}
