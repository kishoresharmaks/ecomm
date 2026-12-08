import type { Metadata } from "next";
import { cookies } from "next/headers";
import { JsonLd } from "@/components/seo/json-ld";
import { StoreDirectoryClient } from "@/components/storefront/store-directory-client";
import {
  browsingLocationQuery,
  parseStorefrontLocationCookie,
  storefrontLocationCookieName,
} from "@/components/storefront/storefront-location-utils";
import { buildBreadcrumbJsonLd, metadataFromSeo, resolveSeoEntry, safeData } from "@/lib/seo";
import { listStorePage } from "@/lib/storefront-api";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await resolveSeoEntry({ entityType: "CUSTOM_ROUTE", routePath: "/stores" });
  return metadataFromSeo(seo, {
    title: "1HandIndia Stores",
    description: "Discover approved marketplace sellers, hyperlocal stores, and wholesale distributors selling on the 1HandIndia marketplace.",
    path: "/stores"
  });
}

export default async function StoreDirectoryPage() {
  const cookieStore = await cookies();
  const serverLocation = parseStorefrontLocationCookie(
    cookieStore.get(storefrontLocationCookieName)?.value,
  );
  const initialLocationKey = [
    serverLocation?.countryCode ?? "",
    serverLocation?.stateCode ?? "",
    serverLocation?.cityCode ?? "",
    serverLocation?.localAreaCode ?? "",
    serverLocation?.pincode ?? "",
  ].join("|");
  const initialStorePage = await safeData(() =>
    listStorePage({
      ...browsingLocationQuery(serverLocation, 24),
      page: 1,
    }),
  );

  return (
    <>
      <JsonLd data={buildBreadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Stores", path: "/stores" }])} />
      <StoreDirectoryClient
        initialStorePage={initialStorePage}
        initialLocationKey={initialLocationKey}
      />
    </>
  );
}
