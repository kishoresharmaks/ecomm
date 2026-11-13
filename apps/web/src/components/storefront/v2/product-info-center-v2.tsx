"use client";

import Link from "next/link";
import type { Route } from "next";
import { BadgeCheck, Star, ShieldCheck } from "lucide-react";
import { cn } from "@indihub/ui";
import { useMarket } from "@/components/market/market-context";
import {
  isPurchasableVariant,
  type ProductSummary,
  type ProductVariant,
} from "@/lib/storefront-api";
import { getStorefrontStockStatus } from "../storefront-stock-status";

type ProductInfoCenterV2Props = {
  product: ProductSummary;
  selectedVariant: ProductVariant | null;
  onSelectVariant: (variantId: string) => void;
  selectedBasePrice: number | null;
  selectedBaseMrp: number | null;
  originalDealPrice: number | null;
  discountPercent: number | null;
  activeDeal: { discountBps: number } | null;
  reviewCount: number;
  averageRating: number | null;
  highlights: string[];
};

export function ProductInfoCenterV2({
  product,
  selectedVariant,
  onSelectVariant,
  selectedBasePrice,
  selectedBaseMrp,
  originalDealPrice,
  discountPercent,
  activeDeal,
  reviewCount,
  averageRating,
  highlights,
}: ProductInfoCenterV2Props) {
  const market = useMarket();

  // Split price into whole and paise for Amazon-style fractional display
  const pricePaise = selectedBasePrice ?? 0;
  const wholePart = Math.floor(pricePaise / 100).toLocaleString("en-IN");
  const paisePart = String(pricePaise % 100).padStart(2, "0");

  const comparePrice = originalDealPrice ?? (selectedBaseMrp && selectedBasePrice && selectedBaseMrp > selectedBasePrice ? selectedBaseMrp : null);

  return (
    <div className="space-y-5">
      {/* Brand & Storefront Header Link */}
      <div className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <Link
          href={`/stores/${product.seller.slug}` as Route}
          className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-[#163B5C] hover:text-[#ED3500] hover:underline"
        >
          Visit {product.seller.storeName} Store
          <BadgeCheck className="h-4 w-4 fill-[#ED3500] text-white" aria-hidden="true" />
        </Link>
        <span className="text-[#98A2B3]">•</span>
        <Link
          href={`/categories/${product.category.slug}` as Route}
          className="text-xs font-semibold text-[#667085] hover:text-[#ED3500]"
        >
          {product.category.name}
        </Link>
      </div>

      {/* Product Title */}
      <h1 className="text-xl font-bold leading-snug tracking-tight text-[#1F2933] md:text-2xl lg:text-3xl">
        {product.name}
      </h1>

      {/* Social Proof & Rating Bar */}
      <div className="flex flex-wrap items-center gap-3 border-b border-[#E5E7EB] pb-4 text-sm font-semibold text-[#667085]">
        <a
          href="#customer-reviews"
          className="inline-flex items-center gap-1.5 transition hover:text-[#ED3500]"
        >
          <span className="font-black text-[#1F2933]">
            {averageRating ? averageRating.toFixed(1) : "New"}
          </span>
          <div className="flex items-center text-[#ED3500]">
            {Array.from({ length: 5 }).map((_, index) => (
              <Star
                key={index}
                className={cn(
                  "h-4 w-4",
                  index < Math.round(averageRating ?? 0) ? "fill-[#ED3500]" : "text-[#D8E2EA]",
                )}
                aria-hidden="true"
              />
            ))}
          </div>
          <span className="text-xs font-bold text-[#175CD3] hover:underline">
            {reviewCount ? `${reviewCount} ratings` : "No ratings yet"}
          </span>
        </a>
        <span className="h-4 w-px bg-[#E5E7EB]" aria-hidden="true" />
        <span className="inline-flex items-center gap-1 text-xs text-[#0F8A5F]">
          <ShieldCheck className="h-4 w-4" aria-hidden="true" />
          Verified Marketplace Listing
        </span>
      </div>

      {/* Amazon-Inspired Price Box with 1HandIndia Brand Accents */}
      <div className="space-y-1.5 border-b border-[#E5E7EB] pb-5">
        <div className="flex items-baseline gap-3">
          {discountPercent ? (
            <span className="text-2xl font-black text-[#ED3500] md:text-3xl">
              -{discountPercent}%
            </span>
          ) : null}

          <div className="flex items-start text-[#1F2933]">
            <span className="text-sm font-black leading-none pt-1">₹</span>
            <span className="text-3xl font-black leading-none tracking-tight md:text-4xl">
              {wholePart}
            </span>
            <span className="text-sm font-black leading-none pt-1">.{paisePart}</span>
          </div>

          {activeDeal ? (
            <span className="rounded-full bg-[#FFF0EC] px-2.5 py-0.5 text-xs font-black text-[#ED3500]">
              Limited Time Deal
            </span>
          ) : null}
        </div>

        {comparePrice ? (
          <p className="text-xs font-semibold text-[#667085]">
            M.R.P.:{" "}
            <span className="line-through">{market.format(comparePrice)}</span>
          </p>
        ) : null}

        <p className="text-xs font-semibold text-[#667085]">
          Inclusive of all taxes
        </p>

        {/* GST & HSN Statutory Tag */}
        {product.hsnCode || product.gstRatePercent ? (
          <div className="mt-2 inline-flex items-center gap-2 rounded-md bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-bold text-[#667085] border border-[#EEF1F4]">
            {product.hsnCode ? <span>HSN: {product.hsnCode}</span> : null}
            {product.hsnCode && product.gstRatePercent ? <span>•</span> : null}
            {product.gstRatePercent ? <span>GST: {product.gstRatePercent}%</span> : null}
          </div>
        ) : null}
      </div>

      {/* Variant Selector */}
      {product.variants.length > 1 ? (
        <div className="space-y-3 border-b border-[#E5E7EB] pb-5">
          <p className="text-xs font-black uppercase tracking-wider text-[#667085]">
            Options / Variants:
          </p>
          <div className="flex flex-wrap gap-2.5">
            {product.variants.map((v, index) => {
              const isSelected = selectedVariant?.id === v.id;
              const purchasable = isPurchasableVariant(v);
              const stock = getStorefrontStockStatus(v.stockQuantity);
              const label = v.variantName?.trim() || `Option ${index + 1}`;

              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={!purchasable}
                  onClick={() => onSelectVariant(v.id)}
                  className={cn(
                    "group relative rounded-lg border px-3.5 py-2 text-left transition-all disabled:opacity-45 disabled:cursor-not-allowed",
                    isSelected
                      ? "border-[#ED3500] bg-[#FFF8F5] shadow-sm ring-1 ring-[#ED3500]"
                      : "border-[#D8E2EA] bg-white hover:border-[#1F2933]",
                  )}
                >
                  <span className="block text-xs font-black text-[#1F2933]">
                    {label}
                  </span>
                  <span className="mt-0.5 block text-[11px] font-semibold text-[#667085]">
                    {market.format(v.pricePaise)}
                  </span>
                  <span
                    className={cn(
                      "mt-0.5 block text-[10px] font-bold",
                      stock.tone === "danger"
                        ? "text-[#C4320A]"
                        : stock.tone === "warning"
                          ? "text-[#B54708]"
                          : "text-[#0F8A5F]",
                    )}
                  >
                    {stock.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Key Features Summary Table */}
      <div className="border-b border-[#E5E7EB] pb-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
          <div>
            <dt className="font-bold text-[#667085]">Seller / Brand</dt>
            <dd className="font-black text-[#1F2933]">{product.seller.storeName}</dd>
          </div>
          <div>
            <dt className="font-bold text-[#667085]">Category</dt>
            <dd className="font-black text-[#1F2933]">{product.category.name}</dd>
          </div>
          {product.taxClassification ? (
            <div>
              <dt className="font-bold text-[#667085]">Tax Classification</dt>
              <dd className="font-black text-[#1F2933]">{product.taxClassification}</dd>
            </div>
          ) : null}
          {selectedVariant?.packageWeightGrams ? (
            <div>
              <dt className="font-bold text-[#667085]">Package Weight</dt>
              <dd className="font-black text-[#1F2933]">{selectedVariant.packageWeightGrams} g</dd>
            </div>
          ) : null}
        </dl>
      </div>

      {/* "About this item" - Amazon-Inspired Bullet Points */}
      {highlights.length ? (
        <div className="space-y-2.5">
          <h2 className="text-sm font-black uppercase tracking-wider text-[#1F2933]">
            About this item
          </h2>
          <ul className="space-y-2 text-xs font-semibold leading-5 text-[#475467]">
            {highlights.map((bullet, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#ED3500]" aria-hidden="true" />
                <span className="break-words">{bullet}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
