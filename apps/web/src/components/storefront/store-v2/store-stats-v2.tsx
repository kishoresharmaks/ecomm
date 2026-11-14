"use client";

import { CalendarDays, Package, Star, ThumbsUp, type LucideIcon } from "lucide-react";
import { cn } from "@indihub/ui";
import type { StoreProfile } from "@/lib/storefront-api";

type StoreStatsV2Props = {
  store: StoreProfile;
  productCount: number;
};

export function StoreStatsV2({ store, productCount }: StoreStatsV2Props) {
  const reviewCount = store.reviewSummary?.reviewCount ?? 0;
  const averageRating = store.reviewSummary?.averageRating ?? null;
  const memberSince = formatMonthYear(store.createdAt ?? store.profile?.createdAt);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
      {/* Live Products */}
      <StatCard
        icon={Package}
        label="Live products"
        value={productCount > 0 ? productCount.toLocaleString("en-IN") : "0"}
        subtext="Available in store"
      />

      {/* Store Rating */}
      <StatCard
        icon={Star}
        label="Store rating"
        value={averageRating !== null && reviewCount > 0 ? `${averageRating.toFixed(1)} / 5` : "New seller"}
        subtext={reviewCount > 0 ? `${reviewCount.toLocaleString("en-IN")} customer rating${reviewCount > 1 ? "s" : ""}` : "No ratings yet"}
        tone={reviewCount > 0 ? "highlight" : "neutral"}
      />

      {/* Customer Reviews */}
      <StatCard
        icon={ThumbsUp}
        label="Reviews"
        value={reviewCount > 0 ? reviewCount.toLocaleString("en-IN") : "0"}
        subtext="Verified purchases"
      />

      {/* Member Since */}
      <StatCard
        icon={CalendarDays}
        label="Established"
        value={memberSince ?? "Active seller"}
        subtext="On 1HandIndia"
      />
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  subtext,
  tone = "neutral",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  subtext?: string;
  tone?: "neutral" | "highlight";
}) {
  return (
    <div className="relative overflow-hidden rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-sm transition hover:border-[#FFD1C4] hover:shadow-md sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">{label}</span>
        <span
          className={cn(
            "grid h-8 w-8 place-items-center rounded-lg",
            tone === "highlight" ? "bg-[#FFF0EC] text-[#ED3500]" : "bg-[#F3F4F6] text-[#475467]",
          )}
        >
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>

      <p className="mt-2 text-xl font-black text-[#1F2933] sm:text-2xl">{value}</p>

      {subtext ? <p className="mt-0.5 text-xs font-medium text-[#667085]">{subtext}</p> : null}
    </div>
  );
}

function formatMonthYear(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(date);
}
