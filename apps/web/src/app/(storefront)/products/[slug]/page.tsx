import type { Metadata } from "next";
import { cookies } from "next/headers";
import { JsonLd } from "@/components/seo/json-ld";
import { ProductDetailClient } from "@/components/storefront/product-detail-client";
import { ProductDetailClientV2 } from "@/components/storefront/v2/product-detail-client-v2";
import {
  buildBreadcrumbJsonLd,
  buildProductJsonLd,
  metadataFromSeo,
  productSeoData,
  productSeoFallbackDescription,
  productSeoFallbackTitle,
} from "@/lib/seo";
import { getThemeSettings, primaryImage } from "@/lib/storefront-api";
import { indihubFetch } from "@/lib/api";

type ProductDetailPageProps = {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ theme?: string }>;
};

export async function generateMetadata({ params }: ProductDetailPageProps): Promise<Metadata> {
  const { slug } = await params;
  const { product, seo } = await productSeoData(slug);
  if (!product) {
    return {
      title: "Product Not Found | 1HandIndia",
      description: "The requested product is not available on 1HandIndia.",
      robots: { index: false, follow: false },
    };
  }

  return metadataFromSeo(seo, {
    title: productSeoFallbackTitle(product),
    description: productSeoFallbackDescription(product),
    path: `/products/${slug}`,
    imageUrl: primaryImage(product),
  });
}

async function resolvePdpTheme(previewTheme?: string): Promise<"V1" | "V2"> {
  let globalTheme: "V1" | "V2" = "V1";
  try {
    const settings = await getThemeSettings();
    if (settings?.pdpTheme === "V2") {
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

  // Security Check (Correction 1): Restrict preview override strictly to authenticated administrators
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

export default async function ProductDetailPage({ params, searchParams }: ProductDetailPageProps) {
  const { slug } = await params;
  const { theme: previewTheme } = (await searchParams) ?? {};

  const [{ product }, activeTheme] = await Promise.all([
    productSeoData(slug),
    resolvePdpTheme(previewTheme),
  ]);

  return (
    <>
      {product ? (
        <JsonLd
          data={[
            buildProductJsonLd(product),
            buildBreadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: product.category.name, path: `/categories/${product.category.slug}` },
              { name: product.name, path: `/products/${product.slug}` },
            ]),
          ]}
        />
      ) : null}
      {activeTheme === "V2" ? (
        <ProductDetailClientV2 slug={slug} initialProduct={product} />
      ) : (
        <ProductDetailClient slug={slug} initialProduct={product} />
      )}
    </>
  );
}
