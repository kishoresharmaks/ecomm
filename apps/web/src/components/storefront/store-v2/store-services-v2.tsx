"use client";

import Link from "next/link";
import type { Route } from "next";
import { Star, Wrench } from "lucide-react";
import { Button } from "@indihub/ui";
import type { ServiceListing } from "@/lib/service-marketplace-api";
import { formatMoney } from "@/lib/storefront-api";
import { StorefrontImage } from "../storefront-image";
import { StorefrontSkeleton } from "../storefront-ui";

type StoreServicesV2Props = {
  services: ServiceListing[];
  isLoading?: boolean;
};

export function StoreServicesV2({ services, isLoading = false }: StoreServicesV2Props) {
  if (isLoading) {
    return (
      <section aria-label="Store services loading" className="space-y-4">
        <h2 className="text-lg font-black text-[#1F2933]">Store Services</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, idx) => (
            <StorefrontSkeleton key={idx} className="h-64 rounded-2xl bg-white" />
          ))}
        </div>
      </section>
    );
  }

  if (services.length === 0) {
    return (
      <section aria-label="Store services" className="rounded-2xl border border-dashed border-[#D0D5DD] bg-white p-12 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FFF0EC] text-[#ED3500]">
          <Wrench className="h-6 w-6" aria-hidden="true" />
        </div>
        <h3 className="mt-4 text-base font-black text-[#1F2933]">No Store Services Available</h3>
        <p className="mt-1 text-xs text-[#667085]">
          This seller currently does not offer on-demand marketplace services or consultations.
        </p>
      </section>
    );
  }

  return (
    <section aria-label="Store services" className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-black text-[#1F2933]">
          Store Services ({services.length})
        </h2>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {services.map((service) => {
          const imageUrl =
            service.images?.find((img) => img.isPrimary)?.url ??
            service.images?.[0]?.url ??
            service.seller.profile?.logoUrl ??
            null;
          const rating = Number(service.serviceRating ?? service.seller.serviceRating ?? 0);
          const reviewCount = service.serviceReviewCount ?? service.seller.serviceReviewCount ?? 0;
          const href = `/services/${service.slug}` as Route;

          return (
            <article
              key={service.id}
              className="group flex flex-col overflow-hidden rounded-2xl border border-[#E5E7EB] bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-[#ED3500] hover:shadow-[0_18px_40px_rgba(22,59,92,0.08)]"
            >
              <Link href={href} className="relative block aspect-[16/10] overflow-hidden bg-[#FFF5F1]">
                <StorefrontImage
                  src={imageUrl}
                  alt={service.title}
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  fallbackLabel={service.title}
                  className="transition duration-500 group-hover:scale-105"
                />
              </Link>

              <div className="flex flex-1 flex-col p-4 sm:p-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFF0EC] px-2.5 py-0.5 text-[10px] font-black uppercase text-[#ED3500]">
                    <Wrench className="h-3 w-3" />
                    {service.pricingModel.replace(/_/g, " ")}
                  </span>
                  {reviewCount > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F8FAFC] px-2.5 py-0.5 text-[10px] font-black text-[#475467]">
                      <Star className="h-3 w-3 fill-[#ED3500] text-[#ED3500]" />
                      {rating.toFixed(1)}
                    </span>
                  ) : null}
                </div>

                <Link href={href} className="mt-2.5 block">
                  <h3 className="line-clamp-2 text-base font-black leading-snug text-[#1F2933] group-hover:text-[#ED3500]">
                    {service.title}
                  </h3>
                </Link>

                {service.description ? (
                  <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#667085]">
                    {service.description}
                  </p>
                ) : null}

                <div className="mt-auto flex items-center justify-between gap-3 pt-4 border-t border-[#F3F4F6]">
                  <div>
                    <span className="block text-[10px] font-bold uppercase text-[#98A2B3]">Pricing</span>
                    <p className="text-sm font-black text-[#1F2933]">
                      {service.pricingModel === "QUOTE_FIRST"
                        ? "Request Quote"
                        : formatMoney(
                            service.basePricePaise ??
                              service.inspectionFeePaise ??
                              service.packages?.[0]?.pricePaise ??
                              0,
                            service.currency,
                          )}
                    </p>
                  </div>

                  <Button asChild size="sm" className="rounded-full">
                    <Link href={href}>Book Service</Link>
                  </Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
