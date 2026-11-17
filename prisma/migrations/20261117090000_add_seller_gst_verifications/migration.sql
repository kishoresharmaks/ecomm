-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GstVerificationStatus') THEN
    CREATE TYPE "GstVerificationStatus" AS ENUM ('VERIFIED', 'FLAGGED_FOR_REVIEW', 'SUSPENDED', 'CANCELLED', 'EXPIRED');
  END IF;
END $$;

-- CreateEnum
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'GstTriggerType') THEN
    CREATE TYPE "GstTriggerType" AS ENUM ('ONBOARDING_INITIAL', 'SELLER_MANUAL_RETRY', 'STORE_PROFILE_UPDATE', 'SCHEDULED_LIFECYCLE_WORKER', 'PRE_PAYOUT_VERIFICATION', 'ADMIN_MANUAL_TRIGGER');
  END IF;
END $$;

-- CreateTable seller_gst_verifications
CREATE TABLE IF NOT EXISTS "seller_gst_verifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "seller_id" UUID NOT NULL,
    "gstin" TEXT NOT NULL,
    "pan_number" TEXT NOT NULL,
    "legal_name" TEXT NOT NULL,
    "trade_name" TEXT,
    "constitution" TEXT,
    "business_type" "SellerBusinessType",
    "tax_registration_status" "SellerTaxRegistrationStatus" NOT NULL,
    "gstin_status" TEXT NOT NULL,
    "einvoice_enabled" BOOLEAN NOT NULL DEFAULT false,
    "verified_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),
    "last_reverified_at" TIMESTAMP(3),
    "status" "GstVerificationStatus" NOT NULL DEFAULT 'VERIFIED',
    "latest_attempt_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_gst_verifications_pkey" PRIMARY KEY ("id")
);

-- Unique constraint for 1-to-1 seller relation
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_gst_verifications_seller_id_key'
  ) THEN
    ALTER TABLE "seller_gst_verifications" ADD CONSTRAINT "seller_gst_verifications_seller_id_key" UNIQUE ("seller_id");
  END IF;
END $$;

-- Indexes for seller_gst_verifications
CREATE INDEX IF NOT EXISTS "seller_gst_verifications_gstin_idx" ON "seller_gst_verifications"("gstin");
CREATE INDEX IF NOT EXISTS "seller_gst_verifications_pan_number_idx" ON "seller_gst_verifications"("pan_number");
CREATE INDEX IF NOT EXISTS "seller_gst_verifications_status_expires_at_idx" ON "seller_gst_verifications"("status", "expires_at");

-- Foreign key for seller_gst_verifications -> sellers
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_gst_verifications_seller_id_fkey'
  ) THEN
    ALTER TABLE "seller_gst_verifications"
      ADD CONSTRAINT "seller_gst_verifications_seller_id_fkey"
      FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- CreateTable seller_gst_verification_histories
CREATE TABLE IF NOT EXISTS "seller_gst_verification_histories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "verification_id" UUID,
    "seller_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "trigger_type" "GstTriggerType" NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'BULKPE',
    "provider_reference" TEXT NOT NULL,
    "gstin_queried" TEXT NOT NULL,
    "pan_queried" TEXT,
    "status_returned" TEXT NOT NULL,
    "is_success" BOOLEAN NOT NULL,
    "raw_response_snapshot" JSONB NOT NULL,
    "discrepancy_notes" TEXT,
    "actor_user_id" UUID,
    "ip_address" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seller_gst_verification_histories_pkey" PRIMARY KEY ("id")
);

-- Unique constraint for idempotency key
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_gst_verification_histories_idempotency_key_key'
  ) THEN
    ALTER TABLE "seller_gst_verification_histories" ADD CONSTRAINT "seller_gst_verification_histories_idempotency_key_key" UNIQUE ("idempotency_key");
  END IF;
END $$;

-- Indexes for seller_gst_verification_histories
CREATE INDEX IF NOT EXISTS "seller_gst_verification_histories_verification_id_created_at_idx" ON "seller_gst_verification_histories"("verification_id", "created_at");
CREATE INDEX IF NOT EXISTS "seller_gst_verification_histories_seller_id_created_at_idx" ON "seller_gst_verification_histories"("seller_id", "created_at");
CREATE INDEX IF NOT EXISTS "seller_gst_verification_histories_gstin_queried_created_at_idx" ON "seller_gst_verification_histories"("gstin_queried", "created_at");

-- Foreign keys for seller_gst_verification_histories
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_gst_verification_histories_verification_id_fkey'
  ) THEN
    ALTER TABLE "seller_gst_verification_histories"
      ADD CONSTRAINT "seller_gst_verification_histories_verification_id_fkey"
      FOREIGN KEY ("verification_id") REFERENCES "seller_gst_verifications"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_gst_verification_histories_seller_id_fkey'
  ) THEN
    ALTER TABLE "seller_gst_verification_histories"
      ADD CONSTRAINT "seller_gst_verification_histories_seller_id_fkey"
      FOREIGN KEY ("seller_id") REFERENCES "sellers"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
