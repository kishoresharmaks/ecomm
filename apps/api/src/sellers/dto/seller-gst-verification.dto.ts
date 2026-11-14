import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, Matches } from "class-validator";
import { SellerBusinessType, SellerTaxRegistrationStatus } from "@indihub/database";

export class VerifyGstinRequestDto {
  @ApiProperty({ example: "29AAJCC6663M1ZA", description: "15-character standard Indian GSTIN" })
  @IsString()
  @Matches(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, {
    message: "gstin must be a valid 15-character GSTIN.",
  })
  gstin!: string;

  @ApiPropertyOptional({ example: "op_gst_7b29e0a2", description: "Client-provided operation idempotency key for retries" })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export class VerifyGstFromPanRequestDto {
  @ApiProperty({ example: "AAJCC6663M", description: "10-character standard Indian PAN" })
  @IsString()
  @Matches(/^[A-Z]{5}[0-9]{4}[A-Z]$/, {
    message: "pan must be a valid 10-character Indian PAN.",
  })
  pan!: string;

  @ApiPropertyOptional({ example: "op_pan_5c38d1b9", description: "Client-provided operation idempotency key for retries" })
  @IsOptional()
  @IsString()
  idempotencyKey?: string;
}

export interface VerifiedGstAddress {
  line1: string;
  line2?: string | undefined;
  area?: string | undefined;
  city: string;
  state: string;
  pincode: string;
}

export interface GstinVerificationResponseDto {
  verified: boolean;
  fallbackToManual: boolean;
  reason?: string | undefined;
  message?: string | undefined;
  gstin?: string | undefined;
  pan?: string | undefined;
  legalName?: string | undefined;
  tradeName?: string | undefined;
  businessType?: SellerBusinessType | null | undefined;
  taxRegistrationStatus?: SellerTaxRegistrationStatus | undefined;
  gstinStatus?: string | undefined;
  reconciled?: boolean | undefined;
  discrepancyNote?: string | undefined;
  address?: VerifiedGstAddress | undefined;
  verificationReference?: string | undefined;
  idempotencyKey?: string | undefined;
}

export interface PanGstinItem {
  gstin: string;
  maskedGstin: string;
  state: string;
  stateCode: string;
  activeStatus: string;
}

export interface PanDiscoveryResponseDto {
  verified: boolean;
  fallbackToManual: boolean;
  reason?: string | undefined;
  message?: string | undefined;
  pan?: string | undefined;
  gstinList?: PanGstinItem[] | undefined;
  idempotencyKey?: string | undefined;
}
