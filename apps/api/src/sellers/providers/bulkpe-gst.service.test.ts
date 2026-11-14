import { beforeEach, describe, expect, it, vi } from "vitest";
import { SellerBusinessType, SellerTaxRegistrationStatus } from "@indihub/database";
import { BulkpeGstService } from "./bulkpe-gst.service";

describe("BulkpeGstService", () => {
  let service: BulkpeGstService;

  beforeEach(() => {
    vi.restoreAllMocks();
    process.env.BULKPE_API_BASE_URL = "https://api.bulkpe.in/client";
    process.env.BULKPE_AUTH_TOKEN = "test_token_123";
    process.env.ENABLE_AUTOMATED_GST_VERIFICATION = "true";
    service = new BulkpeGstService();
  });

  it("masks PAN and GSTIN properly for logging", () => {
    expect(BulkpeGstService.maskPan("AAJCC6663M")).toBe("AAJCC****M");
    expect(BulkpeGstService.maskGstin("29AAJCC6663M1ZA")).toBe("29AAJCC****M1ZA");
    expect(BulkpeGstService.maskPan(null)).toBe("******");
    expect(BulkpeGstService.maskGstin("")).toBe("***************");
  });

  it("falls back gracefully when provider token is missing", async () => {
    process.env.BULKPE_AUTH_TOKEN = "";
    const unconfiguredService = new BulkpeGstService();
    const result = await unconfiguredService.verifyGstin("29AAJCC6663M1ZA");

    expect(result.verified).toBe(false);
    expect(result.fallbackToManual).toBe(true);
    expect(result.reason).toBe("PROVIDER_DISABLED");
  });

  it("verifies and reconciles active regular GSTIN correctly", async () => {
    const mockApiResponse = {
      status: true,
      statusCode: 200,
      data: {
        gstin: "29AAJCC6663M1ZA",
        pan_number: "AAJCC6663M",
        legal_name: "Hero Technologies Private Limited",
        business_name: "Hero Tech",
        constitution_of_business: "Private Limited Company",
        taxpayer_type: "Regular",
        gstin_status: "Active",
        address: "1st Floor, 111, A Block, Sahakar Nagar, Bangalore, Karnataka, 560092",
        address_details: {
          door_no: "111",
          street: "A Block",
          locality: "Sahakar Nagar",
          city: "Bangalore",
          state: "Karnataka",
          pincode: "560092",
        },
        reference: "ref_001",
      },
    };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockApiResponse,
    } as Response);

    const result = await service.verifyGstin("29AAJCC6663M1ZA", "op_test_1");

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(result.verified).toBe(true);
    expect(result.legalName).toBe("Hero Technologies Private Limited");
    expect(result.businessType).toBe(SellerBusinessType.PRIVATE_LIMITED);
    expect(result.taxRegistrationStatus).toBe(SellerTaxRegistrationStatus.GST_REGISTERED);
    expect(result.address?.city).toBe("Bangalore");
    expect(result.address?.pincode).toBe("560092");

    // Second call within 15 mins should hit cache and NOT call fetch again
    const cachedResult = await service.verifyGstin("29AAJCC6663M1ZA", "op_test_2");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(cachedResult.verified).toBe(true);
    expect(cachedResult.legalName).toBe("Hero Technologies Private Limited");
  });

  it("identifies and blocks inactive or cancelled GSTINs", async () => {
    const mockApiResponse = {
      status: true,
      statusCode: 200,
      data: {
        gstin: "29AAJCC6663M1ZA",
        pan_number: "AAJCC6663M",
        gstin_status: "Cancelled",
      },
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockApiResponse,
    } as Response);

    const result = await service.verifyGstin("29AAJCC6663M1ZA");

    expect(result.verified).toBe(false);
    expect(result.fallbackToManual).toBe(false);
    expect(result.reason).toBe("INACTIVE_GSTIN");
    expect(result.message).toContain("Cancelled");
  });

  it("handles upstream HTTP failure with graceful manual fallback", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: false,
      status: 504,
    } as Response);

    const result = await service.verifyGstin("29AAJCC6663M1ZA");

    expect(result.verified).toBe(false);
    expect(result.fallbackToManual).toBe(true);
    expect(result.reason).toBe("PROVIDER_UNAVAILABLE");
  });

  it("discovers state GSTINs from PAN correctly", async () => {
    const mockPanResponse = {
      status: true,
      statusCode: 200,
      data: {
        pan_number: "ASKBB2750Q",
        gstin_list: [
          {
            gstin: "33ASKBB2750Q1ZB",
            state: "Tamil Nadu",
            state_code: "33",
            active_status: "Active",
          },
        ],
      },
    };

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      json: async () => mockPanResponse,
    } as Response);

    const result = await service.verifyGstFromPan("ASKBB2750Q");

    expect(result.verified).toBe(true);
    expect(result.gstinList).toHaveLength(1);
    expect(result.gstinList?.[0]?.state).toBe("Tamil Nadu");
    expect(result.gstinList?.[0]?.maskedGstin).toBe("33ASKBB****Q1ZB");
  });
});
