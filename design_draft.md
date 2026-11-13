# 1HandIndia Cross-Border Export: India-to-Singapore (Phase 1)
## Upstream Concept & Architecture Brief

**Document ID:** BRIEF-XBORDER-SG-20261107  
**Author:** kishoresharmaks  
**Date:** 2026-11-07  
**Status:** PROPOSED / BRAINSTORM COMPLETE (REVISED ARCHITECTURE V5)  
**Target Delivery:** Phase 1 Cross-Border Expansion  

---

## 1. Executive Summary

1HandIndia is introducing Phase 1 cross-border ecommerce export capability, allowing consumers located in **Singapore** to purchase authentic Indian products directly from verified Indian sellers.

To ensure complete stability and regulatory adherence:
- **Zero Domestic Regression:** Domestic India-to-India orders, local delivery partner routing, and statutory tax mechanisms remain 100% isolated. GSTIN remains plaintext in storage to protect existing domestic tax invoices and GSTR-1 review.
- **Three-Branch Destination Routing:** Delivery routing strictly evaluates destination country codes into three discrete branches: domestic India (`IN`), supported export destinations (`SG`), and unserviceable destinations (immediate rejection).
- **Per-Seller Sovereignty & Opt-In:** Sellers control whether their inventory is listed internationally. Overseas selling is disabled by default and can be toggled on/off within 1HandIndia Seller Hub settings.
- **Handling SLA Bounds & Conservative Calendar:** Seller order fulfillment window (`handlingSlaDays`) is strictly bounded between **1 and 7 business days** (default fallback: 2 business days), evaluated via a PostgreSQL holiday calendar table (`HolidayCalendarDate`). If stale, it logs a critical alert and applies a conservative fallback of `handlingSlaDays + 2` business days plus Sundays-only exclusion.
- **Unified Export Eligibility Gate:** A single shared domain function evaluates seller export credentials (verified IEC with one-time PAN/GSTIN match at onboarding, valid GSTIN, and 14-character AD Code), product HS Code (checked against the HS-code Deny-List), positive line value, and category inclusion in an admin-managed Category Allow-List across catalog, cart, checkout, and payment verification.
- **Controlled Rollout with Launch Clearance Guard:** Singapore remains completely invisible and disabled across storefront, cart, checkout, and API until explicitly toggled active in the Admin Control Panel. Toggling to active in production (`INDIHUB_ENVIRONMENT === "production"`) is hard-blocked unless all 8 items in `ExportComplianceClearance` are verified and cleared.
- **Centralized Platform Courier Billing:** 1HandIndia holds the master ShiprocketX enterprise account. The platform pays ShiprocketX directly for international shipping and commercial invoice booking. The customer pays the international shipping charge to the platform at checkout. The shipping fee is retained by the platform to cover carrier invoices and is excluded from seller payouts (`netPayablePaise`).
- **Predictable Financials:** Orders are captured in Indian Rupees (INR) via Razorpay with indicative Singapore Dollar (SGD) conversion using `indicativeSgdCents = Math.round(inrAmountPaise * effectiveSgdPerInr)` with a 2% buffer. The FX snapshot is stamped on the `Order` at order creation time. Fulfillment operates on fixed weight/volumetric slab rate cards via ShiprocketX: 0–500g: ₹950, 501–1,000g: ₹1,350, 1,001–1,500g: ₹1,750, 1,501–2,000g: ₹2,150 (+₹400/500g).
- **Two-Stage Packing Gate (`AWAITING_PACKING`):** Successful payment authorization transitions international packages to `AWAITING_PACKING`. The seller enters physical measurements (`packedWeightGrams`, `packedDimensions`) via the Seller Hub packing endpoint, transitioning the package to `READY_FOR_BOOKING`. The booking worker books shipments only when packed measurements exist.
- **Payment Re-Check on INR Price-Affecting Fields:** Post-payment re-assertion verifies eligibility and asserts that **INR financial amounts only** have not changed. If the seller's LUT expired without an `IGST_PAYMENT` fallback, the package is immediately rejected and refunded (`PACKAGE_NEEDS_REFUND`).
- **Booking-Time FY-Boundary Hold:** If an order was authorized while valid, but during fulfillment the dispatch date exceeds `lutValidTill` before carrier booking, the package enters `HELD_FOR_LUT_RENEWAL` with explicit `heldAt` and `holdExpiresAt` timestamps for up to 7 calendar days before auto-refund.
- **Self-Contained Snapshot & Insert-Only Amendments:** `OrderShipmentPackage.exportSnapshot` contains 100% self-contained data with AES-256-GCM encrypted PAN, IEC, and AD Code. It is **never updated** post-capture. Hold releases are enacted by inserting a versioned row into `ExportSnapshotAmendment` protected by a PostgreSQL trigger. The booking worker reads exclusively from the snapshot and amendments, making zero live queries against seller, product, or location tables.
- **Deterministic Status Roll-Up:** Child package states derive top-level order states: all delivered -> `DELIVERED`; all refunded -> `NEEDS_REFUND` / `REFUNDED`; mixed terminal -> `PARTIALLY_REFUNDED`; active packing/booking/in-transit -> `PROCESSING` / `SHIPPED`.

---

## 2. Multi-Lens Brainstorm Synthesis

### 2.1 Skeptical Architect (`egm-structural`)
* **Multi-Seller Consignment Aggregation (Mandatory):** Domestic orders easily split shipments across multiple sellers. For international shipments, each seller generates an independent export parcel and commercial invoice. If a Singapore buyer checks out with items from 2 different sellers (e.g., 1,250g from Seller A and 400g from Seller B), ShiprocketX charges 2 separate slab rates (₹1,750 + ₹950 = ₹2,700). Quoting a single flat fee causes massive platform freight deficits.
  * **Architectural Mandate:** `DeliveryRoutingService` calculates international shipping charges **per seller consignment** and aggregates them into the final customer delivery quote.
* **Platform Courier Billing Ownership:**
  * 1HandIndia holds the master ShiprocketX enterprise account. The platform pays carrier invoices directly.
  * In compliance with AGENTS.md rule 8.5, seller settlement derives from:
    $$\text{netPayablePaise} = \text{grossSales} - \text{commission} - \text{gstOnCommission} - \text{tds} - \text{tcs} - \text{platformFee} - \text{couponSellerFundedDiscount} + \text{couponAdjustment} + \text{refundAdjustment}$$
  * International air cargo shipping fees collected from the buyer are retained by the platform and **never** disbursed to the seller.
* **Deterministic Status Roll-Up:**
  * Packages in `AWAITING_PACKING`, `READY_FOR_BOOKING`, `BOOKED`, or `IN_TRANSIT` keep the parent order in `PROCESSING` or `SHIPPED`.
  * If all packages in an order fail, the top-level `Order.status` rolls up to `NEEDS_REFUND` (and subsequently `REFUNDED`).
  * If a subset of packages is delivered and a subset is refunded, `Order.status` transitions deterministically to `PARTIALLY_REFUNDED` once all active consignments reach terminal state.
* **COD Elimination:** Cash on Delivery cannot function for international cross-border air cargo. When `countryCode === "SG"`, COD and Bank Transfer payment options are stripped out at the API contract layer, leaving prepaid Razorpay as the only available method.
* **Three-Branch Destination Routing:**
  ```typescript
  if (address.countryCode === "IN") {
    return this.resolveDomesticDeliveryQuote(input);
  }
  if (this.supportedExportCountries.has(address.countryCode)) {
    return this.resolveInternationalDeliveryQuote(input);
  }
  throw new BadRequestException(`Delivery destination country '${address.countryCode}' is not serviceable.`);
  ```
* **Absolute Worker Isolation with Packing Defense-in-Depth:**
  * The booking worker polls only:
    `status = 'READY_FOR_BOOKING' AND deliveryMode = 'INTERNATIONAL_AIR_CARGO' AND packedWeightGrams IS NOT NULL AND packedDimensions IS NOT NULL`.
  * The worker reads physical parcel measurements from `OrderShipmentPackage.packedWeightGrams` and `packedDimensions`, line items and consignee from `exportSnapshot`, and effective LUT metadata from `ExportSnapshotAmendment`.
  * The worker performs **zero queries** against live seller profiles, product tables, or location toggles.

### 2.2 UX & Ergonomics (`egm-design`)
* **Seller Hub Packing Action & SLA Bounds:**
  * Once payment is verified, the seller receives the order in `AWAITING_PACKING`.
  * Seller packs the consignment and calls `POST /api/seller/orders/packages/:id/pack` with `packedWeightGrams` and `packedDimensions` (`lengthCm`, `widthCm`, `heightCm`).
  * Validation: requires positive integer grams (`0 < packedWeightGrams <= 30000g`) and sane dimensions (`1 <= lengthCm, widthCm, heightCm <= 150cm`).
  * State Guard: accepts requests only when `status === 'AWAITING_PACKING'`. If called again with matching values on a package already in `READY_FOR_BOOKING`, returns HTTP 200 idempotently.
  * Upon successful packing, package transitions to `READY_FOR_BOOKING`.
* **Field-Specific Encryption & Credential Display:**
  * Sensitive identifiers (`panNumber`, `iecNumber`, `adCode`) are encrypted at rest with AES-256-GCM under `enc:v1:<iv>:<tag>:<ciphertext>`.
  * `panLast4`, `iecLast4`, and `adCodeLast4` are stored at write time, enabling masked display in Seller Hub and Admin UI (`XXXXXX1234`, `XXXXXXXXXX1234`) without runtime decryption.
  * `gstin` is kept in plaintext in the database to prevent regression across domestic GST invoicing, GSTR-1 review, and tax reporting. It is masked in public API responses (`33XXXXX1234X1ZX`).
* **One-Time IEC / PAN / GSTIN Cross-Match:**
  * During credential onboarding, `verifySellerExportCredentials()` verifies that for PAN-based IECs, `iecNumber === panNumber` and `gstin.substring(2, 12) === panNumber`.
  * Once verified, `iecVerificationStatus = VERIFIED` is stored. Runtime eligibility assertions at checkout and payment verification check `iecVerificationStatus === VERIFIED` without decrypting PAN or IEC.
* **Automated LUT Reminders & Operational Status Copy:**
  * Automated email and Seller Hub dashboard banners trigger **30 days and 15 days prior to `lutValidTill` expiry**.
  * Overseas buyers see transparent, reassuring copy:
    - `AWAITING_PACKING`: *"Order confirmed. Seller is preparing and packing your export parcel."*
    - `HELD_FOR_LUT_RENEWAL`: *"Export documentation processing in progress. Preparing for international dispatch."*
    - `PACKAGE_NEEDS_REFUND`: *"Export item cancelled. Refund of [Amount] initiated to your payment method."*
* **Dual-Currency Clarity & FX Transparency:**
  * Primary badge: `≈ SGD 45.35`
  * Subtitle/Legal reference: `(Billed as ₹2,850 INR)`
  * Checkout Disclosure Banner: *"Your payment will be processed in INR (Indian Rupees) by Razorpay. Your card issuer will apply their prevailing exchange rate and any standard international transaction fees."*
* **DAP Notice at Checkout:**
  * Prominent checkout advisory: *"Delivered at Place (DAP). Any Singapore import GST (9%) and customs duties assessed by Singapore Customs or the carrier may be collected directly upon delivery."*
* **Singapore Address Ergonomics:**
  * Singapore addresses do not use States or Districts. Dynamic form switching based on `countryCode`:
    * Fields: Recipient Name, Singapore Mobile (+65), Street Address, Unit Number (`#XX-YY`), Building Name, 6-digit Postal Code, Country: Singapore (fixed).
* **Non-Returnable Policy UI:**
  * PDP, Cart, Checkout, and Order Details render: *"International Order - Non-Returnable"*. Return action is disabled on `/account/orders/[id]`.

### 2.3 Tax & Regulatory Architect (`backend-db-architecture` & `ecommerce-operations`)
* **Zero-Rated LUT Treatment vs Provisional IGST Fallback:**
  * Standard export shipments are zero-rated under Letter of Undertaking (LUT).
  * If a seller's LUT lapses before booking, the order enters `HELD_FOR_LUT_RENEWAL` for up to 7 calendar days.
  * If the seller renews their LUT or opts for `IGST_PAYMENT`, an admin hold-release action inserts an amendment into `ExportSnapshotAmendment` without modifying `exportSnapshot`.
  * Under `IGST_PAYMENT`, the seller bears the tax advance and claims the refund directly from the tax authority.
* **Tri-State TDS / TCS Setting (`exportTdsTcsBypass`):**
  * Stored in `PlatformSetting` (`key = "tax.export_tds_tcs_bypass"`).
  * Values: `UNSET`, `BYPASS`, `APPLY`.
  * Setting `BYPASS` or `APPLY` is hard-blocked until the `TDS_TCS_APPLICABILITY` compliance clearance item is cleared. If `UNSET`, export checkouts throw `PreconditionFailedException`.
* **Centralized Compliance Clearance Service:**
  * Tracks 8 individual launch blocker items in `ExportComplianceClearance` (seeded as `cleared = false`):
    1. `PAYMENT_REALIZATION` (Razorpay cross-border card capture & e-BRC / FIRC documentation)
    2. `TDS_TCS_APPLICABILITY` (Section 194-O / 52 bypass confirmation)
    3. `LUT_TIMING_BOUNDARY` (order vs dispatch vs invoice date)
    4. `IGST_FALLBACK_CASH_FLOW` (seller tax advance & refund claim / holdback legality)
    5. `COUPON_CUSTOMS_VALUATION` (platform vs seller discount reduction on customs value)
    6. `COMMISSION_GST` (18% GST on marketplace commission for zero-rated exports)
    7. `FREIGHT_GST_EXPORTER_OF_RECORD` (freight GST and sole exporter-of-record standing)
    8. `ICEGATE_AD_CODE_FORMAT` (14-char port registration alignment)
  * In production (`INDIHUB_ENVIRONMENT === "production"`), enabling Singapore requires all 8 items to be present and cleared (empty table fails closed).
* **Conservative Holiday Calendar Engine:**
  * Stores holiday dates in `HolidayCalendarDate` with `stateCode = 'ALL'` for national gazetted holidays and state codes for bank holidays.
  * If the holiday calendar is stale, it logs a critical alert to cloud monitoring and applies a conservative fallback of `handlingSlaDays + 2` business days plus Sundays-only exclusion.

### 2.4 Logistics & Customs Engine (`ecommerce-operations`)
* **ShiprocketX International Integration:**
  * Dedicated adapter (`shiprocket-x.adapter.ts`) generates international CSB-V manifest payloads, customs commercial invoices, HS codes, and recipient contact formatting (+65 mobile numbers).
  * Decrypts seller tax credentials via `FieldEncryptionService` strictly for the carrier payload.
* **Rate Card Slabs & Verification:**
  * 0–500g: ₹950 (`95000` paise)
  * 501–1,000g: ₹1,350 (`135000` paise)
  * 1,001–1,500g: ₹1,750 (`175000` paise)
  * 1,501–2,000g: ₹2,150 (`215000` paise)
  * Additional 500g increment: ₹400 (`40000` paise)
  * *Note:* `ShippingRateCard.deliveryMode` and `countryCode` already exist in `prisma/schema.prisma`.
* **Weight-Variance Policy:**
  * A tolerance of **5% or 100 grams** (whichever is greater) is permitted between the seller's entered `packedWeightGrams` and carrier airport gateway weighment.
  * Discrepancies exceeding the tolerance are debited from seller payouts as `SellerLedgerEntryType.CARRIER_WEIGHT_VARIANCE_DEBIT`. Sellers with >3 unresolved discrepancies in 60 days are suspended from international selling.

### 2.5 Finance & Money
* **FX Rate Unit & Calculation:**
  * `baseSgdPerInr`: base rate stored with 6 decimal places (e.g. `0.015600`).
  * Effective rate with 2% buffer: `effectiveSgdPerInr = baseSgdPerInr * 1.02` (e.g. `0.015912`).
  * Display formula: `indicativeSgdCents = Math.round(inrAmountPaise * effectiveSgdPerInr)`.
  * ₹2,850 INR (`285000` paise) computes to `4535` cents (`≈ SGD 45.35`).
  * Persisted on `Order` at **order creation time** (`fxRateSnapshot`, `fxSnapshotAt`).
* **Settlement Examples:**
  * **Case 1: Full Order Fulfillment (Two Sellers)**
    - Seller A (1,250g package): items = ₹1,500, shipping slab = ₹1,750.
    - Seller B (400g package): items = ₹2,000, shipping slab = ₹950.
    - Buyer pays: ₹1,500 + ₹1,750 + ₹2,000 + ₹950 = **₹6,200 INR**.
    - Carrier billing: Platform pays ShiprocketX ₹1,750 + ₹950 = ₹2,700.
    - Seller A payout: ₹1,500 - ₹150 (comm) - ₹27 (GST) = **₹1,323**.
    - Seller B payout: ₹2,000 - ₹200 (comm) - ₹36 (GST) = **₹1,764**.
    - Platform retains ₹350 commission (+ ₹63 GST). Freight margin = ₹0.
  * **Case 2: Partial Refund (Seller B Package Fails Hold / Re-Check)**
    - Seller B package transitions to `PACKAGE_NEEDS_REFUND` (and `REFUNDED`).
    - Buyer refunded: ₹2,000 items + ₹950 shipping = **₹2,950 INR** via `PackageRefundRecord`.
    - Seller B payout = ₹0; commission (₹200) and GST (₹36) credited back in full.
    - Seller A consignment fulfills normally; settled at **₹1,323**.
    - Order status transitions deterministically to `PARTIALLY_REFUNDED` upon Seller A delivery.
  * **Case 3: Complete Failure (Both Packages Fail)**
    - Full order total of **₹6,200 INR** refunded.
    - Order rolls up to `NEEDS_REFUND` (and `REFUNDED`). All commissions reversed.

### 2.6 Database & Snapshot Design
* **Database Schema Models:**
  * `Order`: `isExport`, `exportDestinationCountry`, `indicativeCurrency`, `indicativeTotalCents`, `fxRateSnapshot`, `fxSnapshotAt`.
  * `SellerProfile`: `panNumber` (enc), `panLast4`, `iecNumber` (enc), `iecLast4`, `adCode` (enc), `adCodeLast4`, `gstin` (plaintext), `internationalSellingEnabled`, `iecVerificationStatus`, `iecVerificationMethod`, `iecVerifiedAt`, `lutNumber`, `lutValidTill`, `exportGstTreatment`, `handlingSlaDays`.
  * `Product`: `hsCode`, `countryOfOrigin`, `customsValuePaise`.
  * `OrderItem`: `hsCodeSnapshot`, `customsDeclaredValuePaise`.
  * `OrderShipmentPackage`: `deliveryMode`, `status` (`AWAITING_PACKING`, `READY_FOR_BOOKING`, `HELD_FOR_LUT_RENEWAL`, `PACKAGE_NEEDS_REFUND`, `REFUNDED`, `BOOKED`, `IN_TRANSIT`, `DELIVERED`, `CANCELLED`), `packedWeightGrams`, `packedDimensions`, `exportSnapshot`, `exportIgstHoldbackPaise`, `heldAt`, `holdExpiresAt`, composite index `[status, deliveryMode]`.
  * `ExportSnapshotAmendment`: insert-only table with `@@unique([packageId, version])` and trigger `trg_export_snapshot_amendments_immutable`.
  * `PackageRefundRecord`: unique refund tracking with `@@unique([packageId])` and unique `idempotencyKey`.
  * `HolidayCalendarDate`: `@@unique([date, stateCode])` with `'ALL'` for national holidays.
  * `ExportComplianceClearance`: individual launch blocker tracking records.
* **Delivery Mode Migration & Backfill Strategy:**
  1. Add `delivery_mode` as nullable (if not already present): `ALTER TABLE "order_shipment_packages" ADD COLUMN IF NOT EXISTS "delivery_mode" "DeliveryMode";`
  2. Backfill from parent `order_shipments.delivery_mode` (with fallback to `LOCAL_DELIVERY_PARTNER` for orphaned rows):
     ```sql
     UPDATE "order_shipment_packages" osp
     SET "delivery_mode" = os."delivery_mode"
     FROM "order_shipments" os
     WHERE osp."order_shipment_id" = os."id"
       AND osp."delivery_mode" IS NULL;

     UPDATE "order_shipment_packages"
     SET "delivery_mode" = 'LOCAL_DELIVERY_PARTNER'::"DeliveryMode"
     WHERE "delivery_mode" IS NULL;
     ```
  3. Set default: `ALTER TABLE "order_shipment_packages" ALTER COLUMN "delivery_mode" SET DEFAULT 'LOCAL_DELIVERY_PARTNER';`
  4. Enforce NOT NULL: `ALTER TABLE "order_shipment_packages" ALTER COLUMN "delivery_mode" SET NOT NULL;`
  5. Verification Query: assert `SELECT COUNT(*) FROM "order_shipment_packages" WHERE "delivery_mode" IS NULL = 0`.

### 2.7 Open Questions & Launch Blockers
1. **Export Payment Realization (Razorpay):** Confirmation on physical goods export under third-party IECs, e-BRC / FIRC issuance, and ICEGATE EDPMS reconciliation.
2. **TDS / TCS Applicability:** CA confirmation on Section 194-O / 52 bypass under LUT (tri-state setting).
3. **LUT Timing Boundary:** Legal evaluation of LUT validity at order date vs dispatch date vs invoice date.
4. **IGST Cash Flow & Seller Reimbursement:** Legality of optional platform holdback (`exportIgstHoldbackPaise`).
5. **Coupon Allocation into Customs Declared Value:** Treatment of platform vs seller discounts under customs valuation rules.
6. **GST on Marketplace Commission:** 18% GST applicability on export facilitation commissions.
7. **GST Treatment of Export Freight & Exporter-of-Record Standing:** Pure agent vs freight aggregator tax treatment, and ensuring seller remains sole Exporter-of-Record on CSB-V.
8. **Carrier Weight-Variance SLA:** Carrier dispute windows and weighment certificate SLAs.
9. **Carrier Slab Overrun Policy (Packed vs Charged Weight):** Policy when seller's entered `packedWeightGrams` at warehouse packing exceeds the customer-quoted weight slab (decision pending with commercial operations).

---

## 3. End-to-End System Sequence

```mermaid
sequenceDiagram
    autonumber
    actor Buyer as Singapore Buyer
    actor Seller as Indian Seller
    participant Web as Web Storefront / Hub
    participant API as NestJS Orders API
    participant Routing as DeliveryRoutingService
    participant Gate as ExportEligibilityService
    participant DB as PostgreSQL Database
    participant PG as Razorpay Gateway
    participant Worker as Background Booking Worker
    participant SRX as ShiprocketX API

    Buyer->>Web: Selects Singapore shipping address
    Web->>API: POST /api/checkout/quote (items, address)
    API->>Routing: resolveDeliveryOptions(items, address)
    Routing->>Routing: Branch: countryCode === "SG"
    Routing->>Gate: evaluateExportEligibility(items, sellers)
    Gate-->>Routing: All items ELIGIBLE
    Routing->>Routing: Calculate per-seller consignment weight slabs (integer grams)
    Routing-->>API: Total delivery quote (aggregated INR + indicative SGD with 2% buffer)
    API-->>Web: Render Order Summary (Dual Currency + DAP Notice)

    Buyer->>Web: Confirms Order & Initiates Payment
    Web->>API: POST /api/checkout/orders (create pending)
    API->>DB: Create Order (isExport=true, fxRateSnapshot stamped) & Package with IMMUTABLE exportSnapshot
    API->>PG: Create Razorpay Order (INR amount)
    PG-->>Web: Razorpay Checkout Modal (Billed in INR)

    Buyer->>PG: Authorizes Card Payment
    PG-->>API: Payment Signature Verification Webhook
    API->>Gate: Re-assert export eligibility
    API->>API: Verify INR price-affecting fields unchanged
    alt Eligibility valid & (LUT valid OR IGST fallback)
        API->>DB: Update package status to AWAITING_PACKING
    else LUT expired without IGST fallback OR Price drift
        API->>DB: Set package to PACKAGE_NEEDS_REFUND
        API->>PG: Trigger partial/full refund to buyer
    end

    Seller->>Web: Opens 1HandIndia Seller Hub Orders
    Seller->>API: POST /api/seller/orders/packages/:id/pack (packedWeightGrams, packedDimensions)
    API->>DB: Validate measurements -> Save on package -> Transition to READY_FOR_BOOKING

    loop Background Booking Worker Poll
        Worker->>DB: Poll packages where status = READY_FOR_BOOKING & packed measurements NOT NULL
        Worker->>Worker: Read packed measurements from OrderShipmentPackage
        Worker->>Worker: Read line items from exportSnapshot & effective LUT from latest ExportSnapshotAmendment
        alt Current date > effective lutValidTill AND effective exportGstTreatment === "LUT_ZERO_RATED"
            Worker->>DB: Set heldAt, holdExpiresAt -> transition to HELD_FOR_LUT_RENEWAL
        else Consignment valid for dispatch
            Worker->>SRX: POST /shipments/create (CSB-V commercial invoice + AWB with packedWeightGrams)
            SRX-->>Worker: AWB Number & Shipping Label URL
            Worker->>DB: Update package status to BOOKED, persist tracking data
        end
    end
```

---

## 4. Verification Quality Gates

* **Gate 1: Master Admin Kill Switch:** With `LocationCountry.enabled = false` for `SG`, verify that Singapore address input at checkout throws an unserviceable error.
* **Gate 2: Unified Export Eligibility:** Verify that an unapproved category, a denied HS code, an unverified IEC, a missing GSTIN, a missing AD Code, or an expired LUT blocks checkout with an explicit error code from `ExportEligibilityStatus`.
* **Gate 3: Domestic Isolation & Zero Regression:** Verify that domestic India-to-India orders, local delivery partner assignment, and 1% TDS / 1% TCS tax deductions execute with zero changes.
* **Gate 4: Multi-Seller Shipping Slab Aggregation:** In a cart with 2 sellers (1,250g package from Seller A, 400g package from Seller B), verify that delivery quote equals the exact sum of both individual slab rates (₹1,750 + ₹950 = ₹2,700) rather than a pooled weight slab.
* **Gate 5: Worker Snapshot Isolation & Packing Defense:** Verify that the ShiprocketX booking worker performs zero queries against live seller, product, or location tables. The worker reads physical dimensions from `OrderShipmentPackage.packedWeightGrams` / `packedDimensions`, line items from `exportSnapshot`, and effective LUT metadata from `ExportSnapshotAmendment`. Rejects booking if packed measurements are missing.
* **Gate 6: In-Flight Order Fulfillment:** Verify that changing a seller's `internationalSellingEnabled` to `false` or disabling `SG` in Admin Settings does not block or fail existing `READY_FOR_BOOKING` international shipments.
* **Gate 7: Category & HS Code Governance:** Verify that items with HS codes listed in `export.deniedHsCodes` are rejected even if their parent category is in `export.allowedCategoryIds`.
* **Gate 8: FY-Boundary Hold, Amendment & 7-Day Auto-Refund:**
  - Verify that a `READY_FOR_BOOKING` package whose dispatch date exceeds effective `lutValidTill` transitions to `HELD_FOR_LUT_RENEWAL` with `heldAt` and `holdExpiresAt` stamped.
  - Verify that an admin hold-release action inserts an immutable record into `ExportSnapshotAmendment` without modifying `exportSnapshot`, returning package to `READY_FOR_BOOKING`.
  - Verify that `ShipmentHoldExpiryWorker` transitions held packages older than 7 calendar days to `PACKAGE_NEEDS_REFUND` (and `REFUNDED`) and triggers a partial refund using the unique `PackageRefundRecord` idempotency key.
* **Gate 9: Package Refund Roll-Up & Settlement Reversal:**
  - Verify that a single failed package triggers a partial refund of its items and allocated shipping fee, reversing marketplace commission and 18% GST on commission.
  - Verify that if all packages in an order fail, the parent `Order.status` automatically rolls up to `NEEDS_REFUND`.
  - Verify that an active order with one delivered package and one refunded package transitions to `PARTIALLY_REFUNDED`.
* **Gate 10: Identifier Masking & Insert-Only Invariant:**
  - Verify that PAN, IEC, GSTIN, and AD Code are masked in all API responses, admin list views, and application logs.
  - Verify that attempts to update or delete rows in `ExportSnapshotAmendment` fail with database constraint error from trigger `trg_export_snapshot_amendments_immutable`.
* **Gate 11: FX Conversion Accuracy & 2% Buffer:**
  - Verify that ₹2,850 INR (`285000` paise) at base rate `0.015600` computes to exactly `4535` cents (`indicativeTotalCents === 4535`, displaying `≈ SGD 45.35`) and that the legal charge note asserts ₹2,850 INR.
  - Verify that `fxRateSnapshot` is persisted on `Order` at order creation time.
* **Gate 12: Compliance Clearance Launch Gate:**
  - Verify that attempting to set `LocationCountry.enabled = true` for `SG` via admin API fails with `PreconditionFailedException` in production (`INDIHUB_ENVIRONMENT === "production"`) if any item in `ExportComplianceClearance` is false or missing.
  - Verify that an empty `export_compliance_clearances` table fails closed.

---

*Drafted with EGM*
