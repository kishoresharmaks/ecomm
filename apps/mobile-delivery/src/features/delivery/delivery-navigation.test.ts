import { afterEach, describe, expect, it, vi } from "vitest";

const { mockPlatform, mockLinking } = vi.hoisted(() => ({
  mockPlatform: { OS: "android" as "android" | "ios" | "web" },
  mockLinking: {
    openURL: vi.fn(async () => true),
  },
}));

vi.mock("react-native", () => ({
  Platform: mockPlatform,
  Linking: mockLinking,
}));

import {
  fallbackMapsDirectionsUrl,
  googleMapsAddressSearchUrl,
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
  openDirectionsUrl,
} from "./delivery-navigation";

describe("delivery-navigation", () => {
  const coords = { latitude: 17.399893, longitude: 78.352926 };

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("builds standard fallback web directions URL", () => {
    expect(fallbackMapsDirectionsUrl(coords)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=17.399893,78.352926",
    );
  });

  it("builds Android native turn-by-turn navigation intent URL on Android", () => {
    mockPlatform.OS = "android";
    expect(googleMapsDirectionsUrl(coords)).toBe(
      "google.navigation:q=17.399893,78.352926",
    );
  });

  it("builds Apple Maps native turn-by-turn directions URL on iOS", () => {
    mockPlatform.OS = "ios";
    expect(googleMapsDirectionsUrl(coords)).toBe(
      "maps://?daddr=17.399893,78.352926",
    );
  });

  it("falls back to standard web directions on non-mobile platform", () => {
    mockPlatform.OS = "web";
    expect(googleMapsDirectionsUrl(coords)).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=17.399893,78.352926",
    );
  });

  it("builds coordinates search and encoded address search URLs", () => {
    expect(googleMapsSearchUrl(coords)).toBe(
      "https://www.google.com/maps/search/?api=1&query=17.399893,78.352926",
    );
    expect(googleMapsAddressSearchUrl("Banjara Hills, Road #12")).toBe(
      "https://www.google.com/maps/search/?api=1&query=Banjara%20Hills%2C%20Road%20%2312",
    );
  });

  it("opens primary navigation URL when supported", async () => {
    mockLinking.openURL.mockResolvedValueOnce(true as never);
    await openDirectionsUrl("google.navigation:q=17.399893,78.352926", "https://maps.google.com");
    expect(mockLinking.openURL).toHaveBeenCalledWith("google.navigation:q=17.399893,78.352926");
    expect(mockLinking.openURL).toHaveBeenCalledTimes(1);
  });

  it("gracefully falls back to web directions URL when primary intent fails", async () => {
    mockLinking.openURL
      .mockRejectedValueOnce(new Error("Activity not found"))
      .mockResolvedValueOnce(true as never);

    await openDirectionsUrl(
      "google.navigation:q=17.399893,78.352926",
      "https://www.google.com/maps/dir/?api=1&destination=17.399893,78.352926",
    );

    expect(mockLinking.openURL).toHaveBeenCalledTimes(2);
    expect(mockLinking.openURL).toHaveBeenNthCalledWith(1, "google.navigation:q=17.399893,78.352926");
    expect(mockLinking.openURL).toHaveBeenNthCalledWith(
      2,
      "https://www.google.com/maps/dir/?api=1&destination=17.399893,78.352926",
    );
  });
});
