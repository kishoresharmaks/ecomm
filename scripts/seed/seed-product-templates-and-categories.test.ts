import { describe, expect, it } from "vitest";
import {
  categoryDefinitions,
  productTemplateDefinitions,
} from "./seed-product-templates-and-categories";
import { ProductListingMode, ProductAttributeScope } from "../../packages/database/src/index";

describe("Product Templates and Category Seed Data Contract", () => {
  it("defines all 10 required product templates with unique codes", () => {
    const requiredCodes = [
      "CLOTHES",
      "FOOD",
      "ELECTRONICS",
      "HOME_APPLIANCES",
      "STATIONERY",
      "MEDICINE",
      "PROPERTY",
      "LAND",
      "RENTAL_HOME",
      "ANIMALS",
    ];

    const definedCodes = productTemplateDefinitions.map((t) => t.code);
    for (const code of requiredCodes) {
      expect(definedCodes).toContain(code);
    }

    // Verify all codes are unique
    const uniqueCodes = new Set(definedCodes);
    expect(uniqueCodes.size).toBe(definedCodes.length);
  });

  it("ensures all template dynamic fields have unique keys within their scope", () => {
    for (const template of productTemplateDefinitions) {
      const productKeys = new Set<string>();
      const variantKeys = new Set<string>();

      for (const field of template.fields) {
        expect(field.label).toBeTruthy();
        expect(field.fieldKey).toMatch(/^[A-Za-z][A-Za-z0-9_]*$/);

        if (field.scope === ProductAttributeScope.PRODUCT) {
          expect(productKeys.has(field.fieldKey)).toBe(false);
          productKeys.add(field.fieldKey);
        } else {
          expect(variantKeys.has(field.fieldKey)).toBe(false);
          variantKeys.add(field.fieldKey);
        }

        // If SELECT or MULTI_SELECT, ensure options array exists when specified
        if (field.fieldType === "SELECT" || field.fieldType === "MULTI_SELECT") {
          expect(Array.isArray(field.options)).toBe(true);
        }
      }
    }
  });

  it("assigns appropriate listing modes across templates", () => {
    const templatesByCode = new Map(productTemplateDefinitions.map((t) => [t.code, t]));

    // E-commerce cart templates
    expect(templatesByCode.get("CLOTHES")?.listingMode).toBe(ProductListingMode.CART);
    expect(templatesByCode.get("FOOD")?.listingMode).toBe(ProductListingMode.CART);
    expect(templatesByCode.get("ELECTRONICS")?.listingMode).toBe(ProductListingMode.CART);
    expect(templatesByCode.get("HOME_APPLIANCES")?.listingMode).toBe(ProductListingMode.CART);
    expect(templatesByCode.get("STATIONERY")?.listingMode).toBe(ProductListingMode.CART);
    expect(templatesByCode.get("MEDICINE")?.listingMode).toBe(ProductListingMode.CART);

    // Enquiry-only real estate / property templates
    expect(templatesByCode.get("PROPERTY")?.listingMode).toBe(ProductListingMode.ENQUIRY_ONLY);
    expect(templatesByCode.get("LAND")?.listingMode).toBe(ProductListingMode.ENQUIRY_ONLY);
    expect(templatesByCode.get("RENTAL_HOME")?.listingMode).toBe(ProductListingMode.ENQUIRY_ONLY);

    // Animals & livestock
    expect(templatesByCode.get("ANIMALS")?.listingMode).toBe(ProductListingMode.CART_AND_ENQUIRY);
  });

  it("verifies regulatory compliance fields on MEDICINE template", () => {
    const medicine = productTemplateDefinitions.find((t) => t.code === "MEDICINE");
    expect(medicine).toBeDefined();

    const fields = medicine!.fields.map((f) => f.fieldKey);
    expect(fields).toContain("prescription_required");
    expect(fields).toContain("drug_license");
    expect(fields).toContain("generic_name");
    expect(fields).toContain("composition");
    expect(fields).toContain("dosage_form");
    expect(fields).toContain("manufacturer");
    expect(fields).toContain("expiry_date");

    const prescriptionField = medicine!.fields.find((f) => f.fieldKey === "prescription_required");
    expect(prescriptionField?.isRequired).toBe(true);

    const drugLicenseField = medicine!.fields.find((f) => f.fieldKey === "drug_license");
    expect(drugLicenseField?.isRequired).toBe(true);
  });

  it("verifies livestock and animal welfare fields on ANIMALS template", () => {
    const animals = productTemplateDefinitions.find((t) => t.code === "ANIMALS");
    expect(animals).toBeDefined();

    const fields = animals!.fields.map((f) => f.fieldKey);
    expect(fields).toContain("animal_type");
    expect(fields).toContain("breed");
    expect(fields).toContain("gender");
    expect(fields).toContain("vaccination_status");
    expect(fields).toContain("health_certificate");
    expect(fields).toContain("origin_location");
    expect(fields).toContain("seller_license");

    const vaxField = animals!.fields.find((f) => f.fieldKey === "vaccination_status");
    expect(vaxField?.isRequired).toBe(true);
  });

  it("ensures all categories point to a valid defined product template", () => {
    const templateCodes = new Set(productTemplateDefinitions.map((t) => t.code));

    for (const category of categoryDefinitions) {
      expect(templateCodes.has(category.templateCode)).toBe(true);
      expect(category.slug).toBeTruthy();
      expect(category.name).toBeTruthy();
    }
  });

  it("ensures all subcategories reference an existing parent category slug", () => {
    const categorySlugs = new Set(categoryDefinitions.map((c) => c.slug));

    for (const category of categoryDefinitions) {
      if (category.parentSlug) {
        expect(categorySlugs.has(category.parentSlug)).toBe(true);
        expect(category.parentSlug).not.toBe(category.slug);
      }
    }
  });

  it("preserves statutory GST and tax mappings for Indian commerce", () => {
    const groceries = categoryDefinitions.find((c) => c.slug === "groceries");
    expect(groceries?.defaultHsnCode).toBe("1006");
    expect(groceries?.defaultGstRatePercent).toBe(5);

    const electronics = categoryDefinitions.find((c) => c.slug === "electronics");
    expect(electronics?.defaultHsnCode).toBe("8517");
    expect(electronics?.defaultGstRatePercent).toBe(18);

    const fashion = categoryDefinitions.find((c) => c.slug === "fashion");
    expect(fashion?.defaultHsnCode).toBe("6109");
    expect(fashion?.defaultGstRatePercent).toBe(5);

    const mensClothing = categoryDefinitions.find((c) => c.slug === "men-s-clothing");
    expect(mensClothing?.defaultHsnCode).toBe("6205");
    expect(mensClothing?.defaultGstRatePercent).toBe(18);
  });
});
