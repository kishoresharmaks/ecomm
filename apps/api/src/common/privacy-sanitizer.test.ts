import { describe, expect, it } from "vitest";
import { isPhoneNumberLike, sanitizePublicOwnerName } from "./privacy-sanitizer";

describe("privacy-sanitizer", () => {
  describe("isPhoneNumberLike", () => {
    it("identifies raw 10-digit Indian phone numbers", () => {
      expect(isPhoneNumberLike("9940875940")).toBe(true);
      expect(isPhoneNumberLike("9840123456")).toBe(true);
    });

    it("identifies phone numbers with country code and formatting", () => {
      expect(isPhoneNumberLike("+91 99408 75940")).toBe(true);
      expect(isPhoneNumberLike("+91-99408-75940")).toBe(true);
      expect(isPhoneNumberLike("+1 (555) 123-4567")).toBe(true);
      expect(isPhoneNumberLike("044-24567890")).toBe(true);
    });

    it("returns false for legitimate business names with numbers", () => {
      expect(isPhoneNumberLike("Studio 99")).toBe(false);
      expect(isPhoneNumberLike("Sector 14 Artisans")).toBe(false);
      expect(isPhoneNumberLike("Crafts 2026")).toBe(false);
      expect(isPhoneNumberLike("Kanchipuram Silks")).toBe(false);
    });

    it("returns false for empty or non-phone inputs", () => {
      expect(isPhoneNumberLike("")).toBe(false);
      expect(isPhoneNumberLike("   ")).toBe(false);
      expect(isPhoneNumberLike("123")).toBe(false);
    });
  });

  describe("sanitizePublicOwnerName", () => {
    it("returns null for phone numbers passed as owner name", () => {
      expect(sanitizePublicOwnerName("9940875940")).toBeNull();
      expect(sanitizePublicOwnerName("+91 99408 75940")).toBeNull();
      expect(sanitizePublicOwnerName("+91-9840123456")).toBeNull();
      expect(sanitizePublicOwnerName("09940875940")).toBeNull();
    });

    it("returns null for null, undefined, or empty values", () => {
      expect(sanitizePublicOwnerName(null)).toBeNull();
      expect(sanitizePublicOwnerName(undefined)).toBeNull();
      expect(sanitizePublicOwnerName("")).toBeNull();
      expect(sanitizePublicOwnerName("   ")).toBeNull();
    });

    it("preserves genuine seller names", () => {
      expect(sanitizePublicOwnerName("Ramesh Kumar")).toBe("Ramesh Kumar");
      expect(sanitizePublicOwnerName("Priya Sundaram")).toBe("Priya Sundaram");
      expect(sanitizePublicOwnerName("Kanchipuram Weaver Cooperative")).toBe("Kanchipuram Weaver Cooperative");
    });

    it("preserves legitimate names containing short numbers", () => {
      expect(sanitizePublicOwnerName("Studio 99")).toBe("Studio 99");
      expect(sanitizePublicOwnerName("Sector 14 Artisans")).toBe("Sector 14 Artisans");
      expect(sanitizePublicOwnerName("Unit 3 Silks")).toBe("Unit 3 Silks");
    });

    it("strips embedded phone numbers from mixed strings", () => {
      expect(sanitizePublicOwnerName("Suresh Kumar (9940875940)")).toBe("Suresh Kumar");
      expect(sanitizePublicOwnerName("Ramesh - +91 9840112233")).toBe("Ramesh");
    });

    it("strips embedded email addresses", () => {
      expect(sanitizePublicOwnerName("Rajesh rajesh@example.com")).toBe("Rajesh");
    });
  });
});
