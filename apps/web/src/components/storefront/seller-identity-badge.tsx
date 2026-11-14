"use client";

import Link from "next/link";
import type { Route } from "next";
import { useState } from "react";
import { cn } from "@indihub/ui";
import { resolveImageSource } from "@/lib/image-url";
import type { SellerSummary } from "@/lib/storefront-api";

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first) return "1H";
  if (parts.length === 1) return first.slice(0, 2).toUpperCase();
  const last = parts[parts.length - 1];
  return ((first[0] ?? "") + (last?.[0] ?? "")).toUpperCase() || "1H";
}

export function resolveOwnerDisplayName(seller?: SellerSummary | null): string {
  if (!seller) return "Verified Merchant";

  // 1. Prioritize store owner contact name from SellerProfile
  const contactName = seller.profile?.contactName?.trim();
  if (contactName) return contactName;

  // 2. User account full name
  const userFullName = seller.user?.fullName?.trim();
  if (userFullName) return userFullName;

  // 3. Fallback to storeName, stripping any legal/corporate entity suffixes (e.g., PVT LTD, PRIVATE LIMITED, LLP)
  const rawStoreName = (seller.storeName || "Verified Merchant").trim();
  const cleaned = rawStoreName
    .replace(/\s+(PRIVATE\s+LIMITED|PVT\.?\s*LTD\.?|LLP|LIMITED|LTD\.?|INC\.?|CORP\.?)\b/gi, "")
    .trim();

  return cleaned || rawStoreName;
}

type SellerIdentityBadgeProps = {
  seller: SellerSummary;
  className?: string;
  avatarClassName?: string;
  showLink?: boolean;
};

export function SellerIdentityBadge({
  seller,
  className,
  avatarClassName,
  showLink = true,
}: SellerIdentityBadgeProps) {
  const [imageFailed, setImageFailed] = useState(false);

  const displayName = resolveOwnerDisplayName(seller);
  const initials = getInitials(displayName);
  const rawLogo = seller.profile?.logoUrl;
  const resolvedLogo = rawLogo ? resolveImageSource(rawLogo) : null;
  const showLogo = Boolean(resolvedLogo && !imageFailed);

  const content = (
    <>
      <span
        className={cn(
          "relative flex h-5 w-5 shrink-0 items-center justify-center overflow-hidden rounded-full border border-[#E5E7EB] bg-[#FFF0EC] text-[10px] font-black text-[#ED3500]",
          avatarClassName,
        )}
      >
        {showLogo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={resolvedLogo!}
            alt={displayName}
            className="h-full w-full object-cover"
            onError={() => setImageFailed(true)}
          />
        ) : (
          <span>{initials}</span>
        )}
      </span>
      <span className="truncate font-bold text-[#1F2933] group-hover:text-[#ED3500] transition-colors">
        {displayName}
      </span>
    </>
  );

  if (showLink && seller.slug) {
    return (
      <Link
        href={`/stores/${seller.slug}` as Route}
        className={cn(
          "group inline-flex min-w-0 items-center gap-1.5 text-xs hover:opacity-90 transition-opacity",
          className,
        )}
        title={`Visit ${displayName}'s store`}
      >
        {content}
      </Link>
    );
  }

  return (
    <div className={cn("inline-flex min-w-0 items-center gap-1.5 text-xs", className)}>
      {content}
    </div>
  );
}
