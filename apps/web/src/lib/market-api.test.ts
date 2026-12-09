import { describe, expect, it } from "vitest";
import {
  convertBaseMinorToMarket,
  defaultMarketCurrency,
  fallbackMarketOptions,
  marketNeedsRefresh,
  resolveEnabledMarketOptions,
} from "./market-api";

describe("market currency helpers", () => {
  it("matches backend rounding for client display conversion", () => {
    expect(
      convertBaseMinorToMarket(41400, {
        ...defaultMarketCurrency,
        baseCurrency: "INR",
        currency: "GBP",
        rate: 0.00937,
      }),
    ).toBe(Math.round((41400 / 100) * 0.00937 * 100));
  });

  it("treats missing, invalid, and expired expiresAt values as stale", () => {
    expect(marketNeedsRefresh({ expiresAt: "" })).toBe(true);
    expect(marketNeedsRefresh({ expiresAt: "not-a-date" })).toBe(true);
    expect(marketNeedsRefresh({ expiresAt: new Date(Date.now() - 1).toISOString() })).toBe(true);
    expect(marketNeedsRefresh({ expiresAt: new Date(Date.now() + 60_000).toISOString() })).toBe(false);
  });

  it("filters to enabled market countries and falls back safely to India when empty", () => {
    expect(resolveEnabledMarketOptions([])).toEqual(fallbackMarketOptions);
    expect(resolveEnabledMarketOptions(null)).toEqual(fallbackMarketOptions);
    expect(
      resolveEnabledMarketOptions([
        { code: "in", currency: "INR", name: "India", enabled: true },
        { code: "SG", currency: "SGD", name: "Singapore", enabled: false },
        { code: "US", currency: "USD", name: "United States", enabled: true },
        { code: "US", currency: "USD", name: "United States", enabled: true },
      ]),
    ).toEqual([
      { code: "IN", currency: "INR", name: "India" },
      { code: "US", currency: "USD", name: "United States" },
    ]);
  });
});
