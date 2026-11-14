import { SellerBusinessType } from "@indihub/database";

export interface GstReconciliationResult {
  businessType: SellerBusinessType | null;
  reconciled: boolean;
  discrepancyNote?: string;
}

/**
 * Reconciles Indian GSTN Constitution of Business string with the 4th character of PAN.
 * Avoids blindly defaulting ambiguous corporate entities to PRIVATE_LIMITED.
 */
export function reconcileBusinessType(
  gstConstitution: string | null | undefined,
  panNumber: string | null | undefined,
): GstReconciliationResult {
  const cleanPan = panNumber?.trim().toUpperCase() ?? "";
  const panChar = cleanPan.length >= 4 ? cleanPan.charAt(3) : null;
  const normalizedConstitution = (gstConstitution ?? "").trim().toLowerCase();

  // 1. Corporate Entities (PAN 'C')
  if (panChar === "C") {
    if (normalizedConstitution.includes("private limited")) {
      return { businessType: SellerBusinessType.PRIVATE_LIMITED, reconciled: true };
    }
    if (normalizedConstitution.includes("public limited")) {
      return { businessType: SellerBusinessType.PUBLIC_LIMITED, reconciled: true };
    }
    // Ambiguous corporate constitution: flag for explicit seller/admin confirmation
    return {
      businessType: null,
      reconciled: false,
      discrepancyNote: `Corporate entity detected (PAN character 'C'), but constitution '${gstConstitution || "Unspecified"}' is ambiguous. Please select Private Limited or Public Limited.`,
    };
  }

  // 2. Individuals and Proprietorships (PAN 'P')
  if (panChar === "P") {
    if (normalizedConstitution.includes("proprietorship") || normalizedConstitution.includes("individual")) {
      return { businessType: SellerBusinessType.PROPRIETORSHIP, reconciled: true };
    }
    return {
      businessType: SellerBusinessType.PROPRIETORSHIP,
      reconciled: false,
      discrepancyNote: `PAN entity is Individual (P), but GSTN constitution is '${gstConstitution || "Unspecified"}'. Assigned Proprietorship with review flag.`,
    };
  }

  // 3. Partnership Firms (PAN 'F')
  if (panChar === "F") {
    return {
      businessType: SellerBusinessType.PARTNERSHIP,
      reconciled: true,
    };
  }

  // 4. Limited Liability Partnerships (PAN 'L')
  if (panChar === "L") {
    return {
      businessType: SellerBusinessType.LLP,
      reconciled: true,
    };
  }

  // 5. Trusts, Societies, HUF, Government Bodies
  if (panChar && ["T", "H", "A", "B", "J", "G"].includes(panChar)) {
    return {
      businessType: SellerBusinessType.OTHER,
      reconciled: true,
    };
  }

  // 6. Direct constitution match when PAN 4th char is missing or irregular
  if (normalizedConstitution.includes("private limited")) {
    return { businessType: SellerBusinessType.PRIVATE_LIMITED, reconciled: true };
  }
  if (normalizedConstitution.includes("public limited")) {
    return { businessType: SellerBusinessType.PUBLIC_LIMITED, reconciled: true };
  }
  if (normalizedConstitution.includes("proprietorship") || normalizedConstitution.includes("individual")) {
    return { businessType: SellerBusinessType.PROPRIETORSHIP, reconciled: true };
  }
  if (normalizedConstitution.includes("partnership")) {
    return { businessType: SellerBusinessType.PARTNERSHIP, reconciled: true };
  }
  if (normalizedConstitution.includes("llp") || normalizedConstitution.includes("limited liability partnership")) {
    return { businessType: SellerBusinessType.LLP, reconciled: true };
  }

  return {
    businessType: null,
    reconciled: false,
    discrepancyNote: `Unrecognized combination: PAN entity char '${panChar || "none"}' and GSTN constitution '${gstConstitution || "none"}'. Left for manual selection.`,
  };
}
