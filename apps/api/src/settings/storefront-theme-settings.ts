import { Prisma } from "@indihub/database";

export const storefrontThemeSettingKey = "storefront.pdp.theme" as const;
export const storefrontThemeSettingGroup = "storefront" as const;

export type StorefrontPdpTheme = "V1" | "V2";

export type StorefrontThemeSettings = {
  pdpTheme: StorefrontPdpTheme;
};

export const defaultStorefrontThemeSettings: StorefrontThemeSettings = {
  pdpTheme: "V1",
} as const;

type SettingReader = {
  setting: {
    findUnique(args: Prisma.SettingFindUniqueArgs): Promise<{ key: string; value: Prisma.JsonValue } | null>;
  };
};

export async function readStorefrontThemeSettings(client: SettingReader): Promise<StorefrontThemeSettings> {
  const setting = await client.setting.findUnique({
    where: { key: storefrontThemeSettingKey },
  });

  if (!setting || setting.value === null || setting.value === undefined) {
    return defaultStorefrontThemeSettings;
  }

  const raw = typeof setting.value === "string" ? setting.value.trim().toUpperCase() : String(setting.value).trim().toUpperCase();

  return {
    pdpTheme: raw === "V2" || raw === '"V2"' ? "V2" : "V1",
  };
}
