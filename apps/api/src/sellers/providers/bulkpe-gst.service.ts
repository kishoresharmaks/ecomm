import { createHash } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { SellerTaxRegistrationStatus } from "@indihub/database";
import {
  GstinVerificationResponseDto,
  PanDiscoveryResponseDto,
  PanGstinItem,
  VerifiedGstAddress,
} from "../dto/seller-gst-verification.dto";
import { reconcileBusinessType } from "../utils/gst-reconciliation";

interface BulkpeGstinApiData {
  gstin?: string;
  pan_number?: string;
  business_name?: string;
  legal_name?: string;
  constitution_of_business?: string;
  taxpayer_type?: string;
  gstin_status?: string;
  address?: string;
  address_details?: {
    door_no?: string;
    bno?: string;
    street?: string;
    st?: string;
    locality?: string;
    loc?: string;
    city?: string;
    dst?: string;
    state?: string;
    stcd?: string;
    pincode?: string;
    pncd?: string;
  };
  reference?: string;
}

interface BulkpeGstinApiResponse {
  status?: boolean;
  statusCode?: number;
  data?: BulkpeGstinApiData;
  message?: string;
}

interface BulkpePanApiItem {
  gstin?: string;
  state?: string;
  state_code?: string;
  active_status?: string;
}

interface BulkpePanApiResponse {
  status?: boolean;
  statusCode?: number;
  data?: {
    pan_number?: string;
    gstin_list?: BulkpePanApiItem[];
  };
  message?: string;
}

interface CachedGstResult {
  data: GstinVerificationResponseDto;
  expiresAt: number;
}

@Injectable()
export class BulkpeGstService {
  private readonly logger = new Logger(BulkpeGstService.name);

  private readonly baseUrl = (process.env.BULKPE_API_BASE_URL || "https://api.bulkpe.in/client").replace(/\/+$/, "");
  private readonly authToken = process.env.BULKPE_AUTH_TOKEN?.trim() || "";
  private readonly timeoutMs = Number(process.env.BULKPE_TIMEOUT_MS) || 8000;
  private readonly isEnabled = (process.env.ENABLE_AUTOMATED_GST_VERIFICATION ?? "true") !== "false";

  // In-memory short-lived cache (15-minute TTL)
  private readonly verificationCache = new Map<string, CachedGstResult>();
  private readonly inFlightPromises = new Map<string, Promise<GstinVerificationResponseDto>>();

  /**
   * Masks PAN for secure application logging (e.g. ASKBB****Q)
   */
  static maskPan(pan?: string | null): string {
    if (!pan || pan.length < 5) return "******";
    return `${pan.slice(0, 5)}****${pan.slice(-1)}`;
  }

  /**
   * Masks GSTIN for secure display and logging (e.g. 33ASKBB****Q1ZB)
   */
  static maskGstin(gstin?: string | null): string {
    if (!gstin || gstin.length < 9) return "***************";
    return `${gstin.slice(0, 7)}****${gstin.slice(-4)}`;
  }

  /**
   * Verifies a 15-character GSTIN against official GSTN records via Bulkpe.
   * Employs short-lived caching and in-flight mutex to avoid duplicate billable hits.
   */
  async verifyGstin(gstin: string, operationId?: string): Promise<GstinVerificationResponseDto> {
    const normalizedGstin = gstin.trim().toUpperCase();
    const effectiveOpId = operationId || `op_gst_${createHash("sha256").update(normalizedGstin).digest("hex").slice(0, 16)}`;

    if (!this.isEnabled || !this.authToken) {
      this.logger.warn(`Bulkpe GST verification skipped (enabled=${this.isEnabled}, tokenSet=${Boolean(this.authToken)})`);
      return {
        verified: false,
        fallbackToManual: true,
        reason: "PROVIDER_DISABLED",
        message: "Automated GST verification is disabled in this environment. Please complete details manually.",
        idempotencyKey: effectiveOpId,
      };
    }

    const cacheKey = createHash("sha256").update(normalizedGstin).digest("hex");
    const cached = this.verificationCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      this.logger.log(`Bulkpe GST cache hit for GSTIN ${BulkpeGstService.maskGstin(normalizedGstin)}`);
      return {
        ...cached.data,
        idempotencyKey: effectiveOpId,
      };
    }

    // In-flight mutex for identical concurrent requests
    const existingPromise = this.inFlightPromises.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }

    const executePromise = this.executeGstinVerification(normalizedGstin, effectiveOpId, cacheKey);
    this.inFlightPromises.set(cacheKey, executePromise);

    try {
      return await executePromise;
    } finally {
      this.inFlightPromises.delete(cacheKey);
    }
  }

  private async executeGstinVerification(
    gstin: string,
    operationId: string,
    cacheKey: string,
  ): Promise<GstinVerificationResponseDto> {
    const url = `${this.baseUrl}/verifyGstin`;
    const maskedGstin = BulkpeGstService.maskGstin(gstin);

    try {
      this.logger.log(`Invoking Bulkpe verifyGstin for ${maskedGstin} [ref: ${operationId}]`);

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.authToken}`,
        },
        body: JSON.stringify({
          gstin,
          reference: operationId,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        this.logger.warn(`Bulkpe verifyGstin returned HTTP ${response.status} for ${maskedGstin}`);
        return {
          verified: false,
          fallbackToManual: true,
          reason: "PROVIDER_UNAVAILABLE",
          message: "Live government verification is temporarily unavailable. Please enter details manually.",
          idempotencyKey: operationId,
        };
      }

      const payload = (await response.json()) as BulkpeGstinApiResponse;
      if (!payload.status || !payload.data) {
        this.logger.warn(`Bulkpe verifyGstin returned status=false: ${payload.message || "Unknown error"}`);
        return {
          verified: false,
          fallbackToManual: true,
          reason: "INVALID_GSTIN",
          message: payload.message || "GSTIN could not be verified against government records. Please check the number or complete manually.",
          idempotencyKey: operationId,
        };
      }

      const data = payload.data;
      const gstinStatus = data.gstin_status?.trim() || "Active";
      const isActive = gstinStatus.toLowerCase() === "active";

      if (!isActive) {
        return {
          verified: false,
          fallbackToManual: false,
          reason: "INACTIVE_GSTIN",
          message: `The GSTIN entered is ${gstinStatus}. Only active GST registrations can be registered for online selling.`,
          gstin,
          pan: data.pan_number,
          gstinStatus,
          idempotencyKey: operationId,
        };
      }

      // Reconcile Constitution + PAN
      const reconciliation = reconcileBusinessType(data.constitution_of_business, data.pan_number);

      // Map Taxpayer Type
      const taxpayerType = (data.taxpayer_type || "Regular").trim().toLowerCase();
      const taxRegistrationStatus = taxpayerType.includes("composition")
        ? SellerTaxRegistrationStatus.COMPOSITION
        : SellerTaxRegistrationStatus.GST_REGISTERED;

      const parsedAddress = this.extractAddress(data);

      const result: GstinVerificationResponseDto = {
        verified: true,
        fallbackToManual: false,
        gstin: data.gstin || gstin,
        pan: data.pan_number,
        legalName: data.legal_name || data.business_name || "",
        tradeName: data.business_name || data.legal_name || "",
        businessType: reconciliation.businessType,
        taxRegistrationStatus,
        gstinStatus: "Active",
        reconciled: reconciliation.reconciled,
        discrepancyNote: reconciliation.discrepancyNote,
        address: parsedAddress,
        verificationReference: data.reference || operationId,
        idempotencyKey: operationId,
      };

      // Store in 15-minute cache
      this.verificationCache.set(cacheKey, {
        data: result,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });

      return result;
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "TimeoutError";
      this.logger.error(`Bulkpe verifyGstin failed for ${maskedGstin}: ${error instanceof Error ? error.message : String(error)}`);

      return {
        verified: false,
        fallbackToManual: true,
        reason: isTimeout ? "GATEWAY_TIMEOUT" : "PROVIDER_ERROR",
        message: "Live government verification is temporarily unresponsive. Please enter your details manually.",
        idempotencyKey: operationId,
      };
    }
  }

  /**
   * Discovers state GSTINs associated with a 10-character PAN via Bulkpe.
   */
  async verifyGstFromPan(pan: string, operationId?: string): Promise<PanDiscoveryResponseDto> {
    const normalizedPan = pan.trim().toUpperCase();
    const effectiveOpId = operationId || `op_pan_${createHash("sha256").update(normalizedPan).digest("hex").slice(0, 16)}`;
    const maskedPan = BulkpeGstService.maskPan(normalizedPan);

    if (!this.isEnabled || !this.authToken) {
      return {
        verified: false,
        fallbackToManual: true,
        reason: "PROVIDER_DISABLED",
        message: "Automated PAN discovery is disabled in this environment. Please enter your GSTIN manually.",
        idempotencyKey: effectiveOpId,
      };
    }

    const url = `${this.baseUrl}/verifyGstFromPan`;

    try {
      this.logger.log(`Invoking Bulkpe verifyGstFromPan for ${maskedPan} [ref: ${effectiveOpId}]`);

      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.authToken}`,
        },
        body: JSON.stringify({
          pan: normalizedPan,
          reference: effectiveOpId,
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (!response.ok) {
        return {
          verified: false,
          fallbackToManual: true,
          reason: "PROVIDER_UNAVAILABLE",
          message: "Unable to discover GSTINs from PAN at this time. Please enter your GSTIN directly.",
          idempotencyKey: effectiveOpId,
        };
      }

      const payload = (await response.json()) as BulkpePanApiResponse;
      if (!payload.status || !payload.data || !Array.isArray(payload.data.gstin_list)) {
        return {
          verified: false,
          fallbackToManual: true,
          reason: "NO_GSTIN_FOUND",
          message: payload.message || "No registered GSTIN found for this PAN.",
          pan: normalizedPan,
          idempotencyKey: effectiveOpId,
        };
      }

      const gstinList: PanGstinItem[] = payload.data.gstin_list.map((item) => {
        const rawGstin = item.gstin?.trim() || "";
        return {
          gstin: rawGstin,
          maskedGstin: BulkpeGstService.maskGstin(rawGstin),
          state: item.state?.trim() || "",
          stateCode: item.state_code?.trim() || "",
          activeStatus: item.active_status?.trim() || "Active",
        };
      });

      return {
        verified: true,
        fallbackToManual: false,
        pan: normalizedPan,
        gstinList,
        idempotencyKey: effectiveOpId,
      };
    } catch (error) {
      const isTimeout = error instanceof Error && error.name === "TimeoutError";
      this.logger.error(`Bulkpe verifyGstFromPan failed for ${maskedPan}: ${error instanceof Error ? error.message : String(error)}`);

      return {
        verified: false,
        fallbackToManual: true,
        reason: isTimeout ? "GATEWAY_TIMEOUT" : "PROVIDER_ERROR",
        message: "Unable to reach GSTN gateway. Please enter your GSTIN directly.",
        idempotencyKey: effectiveOpId,
      };
    }
  }

  private extractAddress(data: BulkpeGstinApiData): VerifiedGstAddress {
    const details = data.address_details || {};
    const line1Parts = [details.door_no || details.bno, details.street || details.st].filter(Boolean);
    const line1 = line1Parts.join(", ") || (data.address ? data.address.split(",")[0]?.trim() : "") || "Registered Office";

    return {
      line1,
      line2: details.locality || details.loc || undefined,
      area: details.locality || details.loc || undefined,
      city: details.city || details.dst || "",
      state: details.state || "",
      pincode: details.pincode || details.pncd || "",
    };
  }
}
