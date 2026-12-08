import type { Metadata } from "next";
import { JsonLd } from "@/components/seo/json-ld";
import { ProductListingClient } from "@/components/storefront/product-listing-client";
import { buildBreadcrumbJsonLd, metadataFromSeo, resolveSeoEntry, safeData } from "@/lib/seo";
import { listStorefrontDeals } from "@/lib/storefront-api";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await resolveSeoEntry({ entityType: "CUSTOM_ROUTE", routePath: "/deals" });
  return metadataFromSeo(seo, {
    title: "Flash Sale Deals | 1HandIndia",
    description: "Browse active flash sale products and limited-time discounts from approved sellers.",
    path: "/deals"
  });
}

export default async function DealsPage() {
  const initialDeals = await safeData(() => listStorefrontDeals({ limit: 24 }));

  return (
    <>
      <JsonLd data={buildBreadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Deals", path: "/deals" }])} />
      <ProductListingClient mode="deals" initialProducts={initialDeals} />
    </>
  );
}
