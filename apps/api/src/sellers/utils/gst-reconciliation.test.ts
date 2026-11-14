import { describe, expect, it } from "vitest";
import { SellerBusinessType } from "@indihub/database";
import { reconcileBusinessType } from "./gst-reconciliation";

describe("reconcileBusinessType", () => {
  it("reconciles Private Limited Company with PAN 'C'", () => {
    const result = reconcileBusinessType("Private Limited Company", "AAJCC6663M");
    expect(result.businessType).toBe(SellerBusinessType.PRIVATE_LIMITED);
    expect(result.reconciled).toBe(true);
  });

  it("reconciles Public Limited Company with PAN 'C'", () => {
    const result = reconcileBusinessType("Public Limited Company", "AAJCC6663M");
    expect(result.businessType).toBe(SellerBusinessType.PUBLIC_LIMITED);
    expect(result.reconciled).toBe(true);
  });

  it("flags ambiguous company constitution with PAN 'C' instead of defaulting to PRIVATE_LIMITED", () => {
    const result = reconcileBusinessType("General Corporate Body", "AAJCC6663M");
    expect(result.businessType).toBeNull();
    expect(result.reconciled).toBe(false);
    expect(result.discrepancyNote).toContain("Corporate entity detected (PAN character 'C')");
  });

  it("reconciles Proprietorship with PAN 'P'", () => {
    const result = reconcileBusinessType("Proprietorship", "ABCPE1234F");
    expect(result.businessType).toBe(SellerBusinessType.PROPRIETORSHIP);
    expect(result.reconciled).toBe(true);
  });

  it("flags discrepancy when PAN is 'P' but constitution is non-proprietorship", () => {
    const result = reconcileBusinessType("Society / Club / Trust", "ABCPE1234F");
    expect(result.businessType).toBe(SellerBusinessType.PROPRIETORSHIP);
    expect(result.reconciled).toBe(false);
    expect(result.discrepancyNote).toContain("Assigned Proprietorship with review flag");
  });

  it("reconciles Partnership Firm with PAN 'F'", () => {
    const result = reconcileBusinessType("Partnership", "ABCFE1234F");
    expect(result.businessType).toBe(SellerBusinessType.PARTNERSHIP);
    expect(result.reconciled).toBe(true);
  });

  it("reconciles LLP with PAN 'L'", () => {
    const result = reconcileBusinessType("Limited Liability Partnership", "ABCLE1234F");
    expect(result.businessType).toBe(SellerBusinessType.LLP);
    expect(result.reconciled).toBe(true);
  });

  it("reconciles Trust or HUF with PAN 'T' or 'H'", () => {
    const trustResult = reconcileBusinessType("Trust", "ABCTE1234F");
    expect(trustResult.businessType).toBe(SellerBusinessType.OTHER);
    expect(trustResult.reconciled).toBe(true);

    const hufResult = reconcileBusinessType("Hindu Undivided Family", "ABCHE1234F");
    expect(hufResult.businessType).toBe(SellerBusinessType.OTHER);
    expect(hufResult.reconciled).toBe(true);
  });

  it("returns null when neither PAN nor constitution can be recognized", () => {
    const result = reconcileBusinessType("Foreign Embassy", "12345");
    expect(result.businessType).toBeNull();
    expect(result.reconciled).toBe(false);
  });
});
