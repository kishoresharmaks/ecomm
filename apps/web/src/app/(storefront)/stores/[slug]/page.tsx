import type { Metadata } from "next";
import { cookies } from "next/headers";
import { JsonLd } from "@/components/seo/json-ld";
import { StoreProfileClient } from "@/components/storefront/store-profile-client";
import { StoreProfileClientV2 } from "@/components/storefront/store-v2/store-profile-client-v2";
import { buildBreadcrumbJsonLd, buildStoreJsonLd, metadataFromSeo, safeData, storeSeoData } from "@/lib/seo";
import { getThemeSettings, listProducts } from "@/lib/storefront-api";
import { indihubFetch } from "@/lib/api";

type StoreProfilePageProps = {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ theme?: string }>;
};

export async function generateMetadata({ params }: StoreProfilePageProps): Promise<Metadata> {
  const { slug } = await params;
  const { store, seo } = await storeSeoData(slug);
  if (!store) {
    return {
      title: "Store Not Found | 1HandIndia",
      description: "The requested store profile is not available on 1HandIndia.",
      robots: { index: false, follow: false },
    };
  }

  const address = store.addresses?.[0];
  const location = [address?.area, address?.city, address?.state].filter(Boolean).join(", ");
  const productCount = store._count?.products ?? 0;
  const reviewCount = store.reviewSummary?.reviewCount ?? 0;
  const fallbackDescription = [
    store.profile?.description?.trim(),
    productCount ? `Shop ${productCount.toLocaleString("en-IN")} live products from ${store.storeName}.` : `Explore products and services from ${store.storeName}.`,
    location ? `Based in ${location}.` : null,
    reviewCount ? `${reviewCount.toLocaleString("en-IN")} customer reviews on 1HandIndia.` : null,
  ]
    .filter(Boolean)
    .join(" ");

  return metadataFromSeo(seo, {
    title: `${store.storeName} | 1HandIndia Store`,
    description: fallbackDescription,
    path: `/stores/${slug}`,
    imageUrl: store.profile?.bannerUrl ?? store.profile?.logoUrl,
  });
}

async function resolveStoreTheme(previewTheme?: string): Promise<"V1" | "V2"> {
  let globalTheme: "V1" | "V2" = "V1";
  try {
    const settings = await getThemeSettings();
    if (settings?.storeTheme === "V2") {
      globalTheme = "V2";
    }
  } catch {
    globalTheme = "V1";
  }

  if (!previewTheme) {
    return globalTheme;
  }

  const normalized = previewTheme.trim().toLowerCase();
  if (normalized !== "v1" && normalized !== "v2") {
    return globalTheme;
  }

  // Security check: restrict preview override strictly to authenticated administrators
  try {
    const cookieStore = await cookies();
    const adminSessionToken = cookieStore.get("indihub_admin_session")?.value;
    if (!adminSessionToken) {
      return globalTheme; // Unauthorized public customer: preview param strictly ignored
    }

    const adminMe = await indihubFetch<{ id: string }>(
      "/api/admin/auth/me",
      undefined,
      { bearerToken: adminSessionToken },
    );

    if (adminMe?.id) {
      return normalized === "v2" ? "V2" : "V1";
    }
  } catch {
    // Auth validation failed -> fallback to global storefront theme
  }

  return globalTheme;
}

export default async function StoreProfilePage({ params, searchParams }: StoreProfilePageProps) {
  const { slug } = await params;
  const { theme: previewTheme } = (await searchParams) ?? {};

  const [{ store }, activeTheme] = await Promise.all([
    storeSeoData(slug),
    resolveStoreTheme(previewTheme),
  ]);
  const initialProducts = store?.id
    ? await safeData(() => listProducts({ sellerId: store.id, limit: activeTheme === "V2" ? 100 : 24 }))
    : null;

  return (
    <>
      {store ? (
        <JsonLd
          data={[
            buildStoreJsonLd(store),
            buildBreadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Stores", path: "/stores" },
              { name: store.storeName, path: `/stores/${store.slug}` },
            ]),
          ]}
        />
      ) : null}

      {activeTheme === "V2" ? (
        <StoreProfileClientV2 slug={slug} initialStore={store} initialProducts={initialProducts} />
      ) : (
        <StoreProfileClient slug={slug} initialStore={store} initialProducts={initialProducts} />
      )}
    </>
  );
}
