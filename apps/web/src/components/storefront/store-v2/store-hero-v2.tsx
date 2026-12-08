"use client";

import { useState } from "react";
import { BadgeCheck, CalendarDays, MapPin, Share2 } from "lucide-react";
import { Button } from "@indihub/ui";
import type { StoreProfile } from "@/lib/storefront-api";
import { StorefrontImage } from "../storefront-image";
import { sellerLocationLabel } from "../storefront-location-utils";

type StoreHeroV2Props = {
  store: StoreProfile;
  productCount: number;
  onNotice?: (message: string) => void;
};

export function StoreHeroV2({ store, productCount, onNotice }: StoreHeroV2Props) {
  const [sharing, setSharing] = useState(false);
  const address = store.addresses?.[0];
  const location = sellerLocationLabel(address);
  const bannerUrl = store.profile?.bannerUrl ?? null;
  const logoUrl = store.profile?.logoUrl ?? null;
  const memberSince = formatMonthYear(store.createdAt ?? store.profile?.createdAt);
  const description = store.profile?.description?.trim();

  // Explicit constraint: Display only store logo and owner name; do NOT show the shop name in proper UI.
  const ownerDisplayName = store.ownerName?.trim() || "Store Owner";

  async function handleShare() {
    setSharing(true);
    const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/stores/${store.slug}` : "";
    const shareText = [
      description,
      productCount ? `${productCount.toLocaleString("en-IN")} live products.` : null,
      location !== "Location not shared" ? location : null,
    ]
      .filter(Boolean)
      .join(" ");

    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        try {
          await navigator.share({
            title: ownerDisplayName,
            text: shareText,
            url: shareUrl,
          });
          onNotice?.("Store link shared.");
          return;
        } catch (error) {
          if (error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError")) {
            return;
          }
        }
      }

      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(`${ownerDisplayName}\n${shareText}\n${shareUrl}`);
        onNotice?.("Store link copied to clipboard.");
        return;
      }

      const textArea = document.createElement("textarea");
      textArea.value = `${ownerDisplayName}\n${shareText}\n${shareUrl}`;
      textArea.setAttribute("readonly", "");
      textArea.style.position = "fixed";
      textArea.style.left = "-9999px";
      textArea.style.top = "0";
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand("copy");
        onNotice?.("Store link copied to clipboard.");
      } finally {
        document.body.removeChild(textArea);
      }
    } catch {
      onNotice?.("Unable to copy store link right now.");
    } finally {
      setSharing(false);
    }
  }

  return (
    <header className="relative overflow-hidden rounded-2xl border border-[#FFE0D6] bg-white shadow-[0_12px_40px_rgba(22,59,92,0.06)] md:rounded-[28px]">
      {/* Background Banner */}
      <div className="relative isolate min-h-[160px] overflow-hidden bg-[#FFF7F3] sm:min-h-[220px] md:min-h-[260px]">
        {bannerUrl ? (
          <span className="absolute inset-0 -z-20 opacity-25">
            <StorefrontImage
              src={bannerUrl}
              alt="Store banner"
              priority
              sizes="100vw"
              fallbackLabel={ownerDisplayName}
            />
          </span>
        ) : null}
        <span className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_80%_20%,rgba(237,53,0,0.14),transparent_40%),linear-gradient(135deg,#FFFFFF_0%,#FFF8F5_60%,#FFF0EC_100%)]" />
        <span className="absolute inset-0 -z-10 opacity-35 [background-image:radial-gradient(rgba(237,53,0,0.15)_1px,transparent_1px)] [background-size:16px_16px]" />
      </div>

      {/* Profile Bar */}
      <div className="relative px-5 pb-6 pt-0 sm:px-8 sm:pb-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-end gap-4 sm:gap-6">
            {/* Store Logo — Centered, Focused, and Auto-Fitted */}
            <div className="relative -mt-14 h-24 w-24 shrink-0 rounded-2xl border-4 border-white bg-white shadow-[0_14px_36px_rgba(22,59,92,0.14)] sm:-mt-20 sm:h-32 sm:w-32 sm:rounded-[24px] sm:border-[6px] md:-mt-24 md:h-36 md:w-36">
              <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-xl bg-white sm:rounded-[18px]">
                <StorefrontImage
                  src={logoUrl}
                  alt="Store logo"
                  priority
                  sizes="(max-width: 640px) 96px, (max-width: 768px) 128px, 144px"
                  className="h-full w-full object-cover object-center scale-[1.2] sm:scale-[1.3] transition duration-300"
                  fallbackLabel={ownerDisplayName.slice(0, 2).toUpperCase()}
                />
              </div>
              <span
                className="absolute -bottom-1 -right-1 z-10 grid h-7 w-7 place-items-center rounded-full border-2 border-white bg-[#ED3500] text-white shadow-md sm:h-8 sm:w-8"
                title="Verified Seller"
                aria-label="Verified Seller"
              >
                <BadgeCheck className="h-4 w-4 sm:h-5 sm:w-5" aria-hidden="true" />
              </span>
            </div>

            {/* Owner Name & Badges (Shop name intentionally omitted per explicit prompt instruction) */}
            <div className="min-w-0 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full border border-[#FFD8CA] bg-[#FFF2ED] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-[#ED3500] sm:text-xs">
                  Marketplace Seller
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-white px-2.5 py-0.5 text-[10px] font-bold text-[#475467] sm:text-xs">
                  <BadgeCheck className="h-3 w-3 text-[#ED3500]" /> Verified
                </span>
              </div>

              <h1 className="mt-1.5 truncate text-xl font-black tracking-tight text-[#1F2933] sm:text-2xl md:text-3xl">
                {ownerDisplayName}
              </h1>

              {/* Location & Member Since metadata */}
              <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#667085]">
                {location !== "Location not shared" ? (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5 text-[#ED3500]" aria-hidden="true" />
                    {location}
                  </span>
                ) : null}
                {memberSince ? (
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5 text-[#ED3500]" aria-hidden="true" />
                    Member since {memberSince}
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* Action buttons */}
          <div className="flex items-center gap-2 pt-2 sm:pt-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleShare()}
              disabled={sharing}
              className="rounded-full border-[#FFD1C4] bg-white text-[#1F2933] shadow-sm hover:border-[#ED3500] hover:bg-[#FFF5F2] hover:text-[#ED3500]"
            >
              <Share2 className="h-4 w-4 text-[#ED3500]" aria-hidden="true" />
              Share store
            </Button>
          </div>
        </div>

        {/* Store description if provided */}
        {description ? (
          <p className="mt-4 max-w-3xl text-sm font-medium leading-relaxed text-[#475467] sm:text-base">
            {description}
          </p>
        ) : null}
      </div>
    </header>
  );
}

function formatMonthYear(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(date);
}
