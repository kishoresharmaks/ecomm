"use client";

import { BadgeCheck, Star } from "lucide-react";
import { cn } from "@indihub/ui";
import type { PaginatedProductReviews, ProductReviewSummary } from "@/lib/storefront-api";
import { StorefrontSkeleton } from "../storefront-ui";

type StoreReviewsV2Props = {
  summary?: ProductReviewSummary | null | undefined;
  reviews?: PaginatedProductReviews | null | undefined;
  isLoading?: boolean;
};

export function StoreReviewsV2({ summary, reviews, isLoading = false }: StoreReviewsV2Props) {
  const activeSummary = reviews?.summary ?? summary;
  const reviewCount = activeSummary?.reviewCount ?? 0;
  const averageRating = activeSummary?.averageRating ?? null;
  const items = reviews?.items ?? [];

  return (
    <section aria-label="Customer reviews for this store" className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm md:p-8">
      <div className="grid gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
        {/* Left Column: Summary & Star Breakdown */}
        <div className="space-y-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#FFF0EC] text-[#ED3500]">
                <Star className="h-4 w-4 fill-[#ED3500]" aria-hidden="true" />
              </span>
              <h2 className="text-lg font-black text-[#1F2933]">Store Ratings & Reviews</h2>
            </div>

            <div className="mt-3 flex items-center gap-2.5">
              <div className="flex items-center text-[#ED3500]">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <Star
                    key={idx}
                    className={cn(
                      "h-5 w-5",
                      idx < Math.round(averageRating ?? 0) ? "fill-[#ED3500]" : "text-[#D8E2EA]",
                    )}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="text-xl font-black text-[#1F2933]">
                {averageRating !== null && reviewCount > 0 ? `${averageRating.toFixed(1)} / 5` : "Unrated"}
              </span>
            </div>

            <p className="mt-1 text-xs font-semibold text-[#667085]">
              {reviewCount > 0
                ? `Based on ${reviewCount.toLocaleString("en-IN")} customer rating${reviewCount > 1 ? "s" : ""}`
                : "No customer ratings yet for this store."}
            </p>
          </div>

          {/* 5-Star Histogram */}
          {activeSummary?.distribution && reviewCount > 0 ? (
            <div className="space-y-2 border-t border-[#F3F4F6] pt-4">
              {[5, 4, 3, 2, 1].map((star) => {
                const count = activeSummary.distribution[star as 1 | 2 | 3 | 4 | 5] ?? 0;
                const percent = reviewCount > 0 ? Math.round((count / reviewCount) * 100) : 0;

                return (
                  <div key={star} className="flex items-center gap-2 text-xs font-semibold text-[#475467]">
                    <span className="w-12 shrink-0">{star} star</span>
                    <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-[#E5E7EB]">
                      <div
                        className="h-full rounded-full bg-[#ED3500] transition-all duration-300"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="w-9 shrink-0 text-right text-[11px] font-bold text-[#667085]">
                      {percent}%
                    </span>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="rounded-xl bg-[#FAFAFA] p-3 text-xs text-[#667085]">
            <p>
              Only customers with verified delivered purchases can submit reviews on 1HandIndia.
            </p>
          </div>
        </div>

        {/* Right Column: Review List */}
        <div className="space-y-4">
          <h3 className="text-base font-black text-[#1F2933]">
            {items.length > 0 ? "Recent Verified Customer Reviews" : "Customer Reviews"}
          </h3>

          {isLoading ? (
            <div className="space-y-3">
              <StorefrontSkeleton className="h-24 rounded-xl bg-[#F8FAFC]" />
              <StorefrontSkeleton className="h-24 rounded-xl bg-[#F8FAFC]" />
            </div>
          ) : items.length > 0 ? (
            <div className="divide-y divide-[#E5E7EB]">
              {items.map((review) => {
                const reviewDate = review.publishedAt ?? review.createdAt;
                const formattedDate = reviewDate
                  ? new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(
                      new Date(reviewDate),
                    )
                  : null;

                return (
                  <article key={review.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-[#1F2933]">
                          {review.customer?.displayName || "Verified Customer"}
                        </span>
                        {review.isVerifiedPurchase ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#ECFDF3] px-2 py-0.5 text-[10px] font-bold text-[#027A48]">
                            <BadgeCheck className="h-3 w-3 text-[#12B76A]" />
                            Verified Purchase
                          </span>
                        ) : null}
                      </div>

                      {formattedDate ? (
                        <span className="text-[11px] font-medium text-[#98A2B3]">{formattedDate}</span>
                      ) : null}
                    </div>

                    <div className="flex items-center gap-2">
                      <div className="flex text-[#ED3500]">
                        {Array.from({ length: 5 }).map((_, idx) => (
                          <Star
                            key={idx}
                            className={cn(
                              "h-3.5 w-3.5",
                              idx < review.rating ? "fill-[#ED3500]" : "text-[#D8E2EA]",
                            )}
                            aria-hidden="true"
                          />
                        ))}
                      </div>
                      {review.title ? (
                        <span className="text-xs font-bold text-[#1F2933]">{review.title}</span>
                      ) : null}
                    </div>

                    {review.comment ? (
                      <p className="text-xs font-medium leading-relaxed text-[#475467]">{review.comment}</p>
                    ) : null}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#D0D5DD] bg-[#FAFAFA] p-8 text-center">
              <p className="text-sm font-bold text-[#1F2933]">No reviews yet</p>
              <p className="mt-1 text-xs text-[#667085]">
                {reviewCount > 0
                  ? "Reviews for products purchased from this store are aggregated above."
                  : "Customers who purchase items from this store can review their orders after delivery."}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
