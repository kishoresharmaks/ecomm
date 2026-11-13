"use client";

import { BadgeCheck, Star } from "lucide-react";
import { cn } from "@indihub/ui";
import type { PaginatedProductReviews } from "@/lib/storefront-api";
import { StorefrontSkeleton } from "../storefront-ui";

type ProductReviewsV2Props = {
  reviews: PaginatedProductReviews | undefined;
  isLoading: boolean;
};

export function ProductReviewsV2({ reviews, isLoading }: ProductReviewsV2Props) {
  const summary = reviews?.summary;
  const reviewCount = summary?.reviewCount ?? 0;
  const averageRating = summary?.averageRating ?? null;
  const items = reviews?.items ?? [];

  return (
    <section id="customer-reviews" className="rounded-2xl border border-[#E5E7EB] bg-white p-6 md:p-8 shadow-sm">
      <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-12">
        {/* Left Column: Rating Summary & Histogram */}
        <div className="space-y-5">
          <div>
            <h2 className="text-xl font-bold text-[#1F2933]">Customer Reviews</h2>
            <div className="mt-2 flex items-center gap-2">
              <div className="flex items-center text-[#ED3500]">
                {Array.from({ length: 5 }).map((_, index) => (
                  <Star
                    key={index}
                    className={cn(
                      "h-5 w-5",
                      index < Math.round(averageRating ?? 0) ? "fill-[#ED3500]" : "text-[#D8E2EA]",
                    )}
                    aria-hidden="true"
                  />
                ))}
              </div>
              <span className="text-lg font-black text-[#1F2933]">
                {averageRating ? `${averageRating.toFixed(1)} out of 5` : "Not rated yet"}
              </span>
            </div>
            <p className="mt-1 text-xs font-semibold text-[#667085]">
              {reviewCount ? `${reviewCount} global ratings` : "Be the first to review this product."}
            </p>
          </div>

          {/* 5-tier Histogram Bars */}
          {summary ? (
            <div className="space-y-2.5">
              {[5, 4, 3, 2, 1].map((rating) => {
                const count = summary.distribution[rating as 1 | 2 | 3 | 4 | 5] ?? 0;
                const percent = reviewCount ? Math.round((count / reviewCount) * 100) : 0;

                return (
                  <div key={rating} className="flex items-center gap-2.5 text-xs font-bold text-[#1F2933]">
                    <span className="w-12 text-[#175CD3] hover:underline cursor-default">
                      {rating} star
                    </span>
                    <div className="h-3 flex-1 overflow-hidden rounded-full bg-[#E5E7EB]">
                      <div
                        className="h-full rounded-full bg-[#ED3500] transition-all duration-300"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <span className="w-8 text-right font-semibold text-[#667085]">{percent}%</span>
                  </div>
                );
              })}
            </div>
          ) : null}

          <div className="border-t border-[#F0F4F8] pt-4 text-xs font-semibold text-[#667085]">
            <p>
              Customer reviews from verified purchases on 1HandIndia are checked for authenticity.
            </p>
          </div>
        </div>

        {/* Right Column: Review Cards */}
        <div className="space-y-4">
          <h3 className="text-base font-black text-[#1F2933]">
            {items.length ? "Top reviews from verified buyers" : "Customer feedback"}
          </h3>

          {isLoading ? (
            <div className="space-y-3">
              <StorefrontSkeleton className="h-24 bg-[#F8FAFC]" />
              <StorefrontSkeleton className="h-24 bg-[#F8FAFC]" />
            </div>
          ) : items.length ? (
            <div className="divide-y divide-[#E5E7EB]">
              {items.map((review) => (
                <article key={review.id} className="py-4 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-black text-[#1F2933]">{review.customer.displayName}</span>
                    {review.isVerifiedPurchase ? (
                      <span className="inline-flex items-center gap-1 font-bold text-[#0F8A5F]">
                        <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Verified Purchase
                      </span>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center text-[#ED3500]">
                      {Array.from({ length: 5 }).map((_, index) => (
                        <Star
                          key={index}
                          className={cn(
                            "h-3.5 w-3.5",
                            index < review.rating ? "fill-[#ED3500]" : "text-[#D8E2EA]",
                          )}
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                    {review.title ? (
                      <span className="text-xs font-black text-[#1F2933]">{review.title}</span>
                    ) : null}
                  </div>

                  {review.comment ? (
                    <p className="text-xs font-semibold leading-relaxed text-[#475467]">
                      {review.comment}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-[#D8E2EA] bg-[#F8FAFC] p-6 text-center text-xs font-semibold text-[#667085]">
              No customer reviews submitted yet.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
