import { describe, expect, it } from "vitest";
import {
  defaultStorefrontThemeSettings,
  readStorefrontThemeSettings,
  storefrontPdpThemeSettingKey,
  storefrontStoreThemeSettingKey,
  storefrontThemeSettingKey,
} from "./storefront-theme-settings";

describe("readStorefrontThemeSettings", () => {
  it("defaults to V1 when no setting is found", async () => {
    const mockClient = {
      setting: {
        findUnique: async () => null,
      },
    };

    const result = await readStorefrontThemeSettings(mockClient);
    expect(result).toEqual(defaultStorefrontThemeSettings);
    expect(result.pdpTheme).toBe("V1");
    expect(result.storeTheme).toBe("V1");
  });

  it("reads V2 when setting is explicitly V2", async () => {
    const mockClient = {
      setting: {
        findUnique: async ({ where }: { where: { key: string } }) => {
          if (where.key === storefrontPdpThemeSettingKey) {
            return { key: storefrontPdpThemeSettingKey, value: "V2" };
          }
          if (where.key === storefrontStoreThemeSettingKey) {
            return { key: storefrontStoreThemeSettingKey, value: "V2" };
          }
          return null;
        },
      },
    };

    const result = await readStorefrontThemeSettings(mockClient);
    expect(result.pdpTheme).toBe("V2");
    expect(result.storeTheme).toBe("V2");
  });

  it("reads V2 when setting is quoted JSON string \"V2\"", async () => {
    const mockClient = {
      setting: {
        findUnique: async ({ where }: { where: { key: string } }) => {
          if (where.key === storefrontPdpThemeSettingKey) {
            return { key: storefrontPdpThemeSettingKey, value: '"V2"' };
          }
          if (where.key === storefrontStoreThemeSettingKey) {
            return { key: storefrontStoreThemeSettingKey, value: '"V2"' };
          }
          return null;
        },
      },
    };

    const result = await readStorefrontThemeSettings(mockClient);
    expect(result.pdpTheme).toBe("V2");
    expect(result.storeTheme).toBe("V2");
  });

  it("defaults to V1 for unrecognized values", async () => {
    const mockClient = {
      setting: {
        findUnique: async () => ({ key: storefrontThemeSettingKey, value: "UNKNOWN_THEME" }),
      },
    };

    const result = await readStorefrontThemeSettings(mockClient);
    expect(result.pdpTheme).toBe("V1");
    expect(result.storeTheme).toBe("V1");
  });

  it("allows PDP and Store themes to be configured independently", async () => {
    const mockClient = {
      setting: {
        findUnique: async ({ where }: { where: { key: string } }) => {
          if (where.key === storefrontPdpThemeSettingKey) {
            return { key: storefrontPdpThemeSettingKey, value: "V2" };
          }
          if (where.key === storefrontStoreThemeSettingKey) {
            return { key: storefrontStoreThemeSettingKey, value: "V1" };
          }
          return null;
        },
      },
    };

    const result = await readStorefrontThemeSettings(mockClient);
    expect(result.pdpTheme).toBe("V2");
    expect(result.storeTheme).toBe("V1");
  });
});
