import type { Metadata, MetadataRoute } from "next";
import * as React from "react";
import { brandConfig } from "@indihub/config";
import { apiRequestTimeoutMs, serverApiBaseUrl, skipDefaultLocalApiOnServer } from "./api";

type CacheWrapper = <T extends (...args: never[]) => unknown>(fn: T) => T;
const requestCache: CacheWrapper =
  typeof (React as { cache?: CacheWrapper }).cache === "function"
    ? (React as { cache: CacheWrapper }).cache
    : (fn) => fn;
import { resolveImageSource } from "./image-url";
import { getCategory, getCmsPage, getProduct, getStoreProfile, listCategories, listProducts, listStores, primaryImage, primaryVariant, type CategorySummary, type CmsPage, type ProductSummary, type StoreProfile } from "./storefront-api";

export type SeoEntityType =
  | "HOME"
  | "PRODUCT"
  | "CATEGORY"
  | "STORE"
  | "CMS_PAGE"
  | "B2B_LANDING"
  | "SELLER_LANDING"
  | "POLICY"
  | "SEARCH"
  | "CUSTOM_ROUTE";

export type SeoEntry = {
  id: string;
  entityType: SeoEntityType;
  entityId?: string | null;
  routePath?: string | null;
  metaTitle?: string | null;
  metaDescription?: string | null;
  canonicalUrl?: string | null;
  robotsDirective?: string | null;
  ogTitle?: string | null;
  ogDescription?: string | null;
  ogImageUrl?: string | null;
  twitterTitle?: string | null;
  twitterDescription?: string | null;
  twitterImageUrl?: string | null;
  focusKeyword?: string | null;
  structuredDataType?: string | null;
  seoScore?: number;
  status?: string;
};

export type SitemapEntry = {
  path: string;
  lastModified?: string;
  changeFrequency?: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority?: number;
  source?: string;
};

type SeoFallback = {
  title: string;
  description: string;
  path: string;
  imageUrl?: string | null | undefined;
  type?: "website" | "article";
};

export type SeoAnalyticsSettings = {
  googleAnalyticsId: string;
  googleSearchConsoleId: string;
  googleTagManagerId: string;
  googleAdsId: string;
};

function getSiteUrl() {
  const urlStr = (process.env.NEXT_PUBLIC_WEB_URL ?? "https://1handindia.com").replace(/\/$/, "");
  try {
    const parsed = new URL(urlStr);
    if (parsed.hostname !== "localhost" && parsed.hostname !== "127.0.0.1" && parsed.port) {
      parsed.port = "";
      return parsed.toString().replace(/\/$/, "");
    }
  } catch {
    // Ignore invalid URL
  }
  return urlStr;
}

export const siteUrl = getSiteUrl();

export const publicRobotsAllow = [
  "/",
  "/stores",
  "/products",
  "/categories",
  "/services",
  "/deals",
  "/about",
  "/contact",
  "/seller",
  "/seller/register",
  "/b2b",
  "/b2b/register",
  "/privacy-policy",
  "/refund-return-policy",
  "/seller-policy",
  "/shipping-policy",
  "/terms-and-conditions",
  "/account-deletion",
  "/llms.txt",
  "/llms-full.txt"
] as const;

export const privateRobotsDisallow = [
  "/admin",
  "/account",
  "/checkout",
  "/cart",
  "/courier",
  "/delivery",
  "/finance",
  "/api",
  "/sign-in",
  "/sign-up",
  "/login",
  "/register",
  "/track-order",
  "/checkout/success",
  "/support",
  "/security",
  "/seller/products",
  "/seller/orders",
  "/seller/profile",
  "/seller/store-profile",
  "/seller/pending-approval",
  "/seller/finance",
  "/seller/b2b-enquiries",
  "/seller/b2b-orders",
  "/seller/coupons",
  "/seller/deals",
  "/seller/reports",
  "/seller/returns",
  "/seller/reviews",
  "/seller/subscription",
  "/b2b/company-profile",
  "/b2b/enquiries",
  "/b2b/orders",
  "/b2b/sign-in",
  "/b2b/sign-up"
] as const;

export const aiSearchBotUserAgents = [
  "OAI-SearchBot",
  "Claude-SearchBot",
  "PerplexityBot"
] as const;

export const aiTrainingBotUserAgents = [
  "GPTBot",
  "ClaudeBot",
  "CCBot",
  "Google-Extended",
  "Applebot-Extended",
  "cohere-ai"
] as const;

export const staticSitemapDefaultDate = new Date("2026-01-01T00:00:00.000Z");

export const staticPublicSitemapEntries = [
  { path: "/", changeFrequency: "daily", priority: 1.0, source: "homepage" },
  { path: "/stores", changeFrequency: "daily", priority: 0.9, source: "stores" },
  { path: "/categories", changeFrequency: "daily", priority: 0.9, source: "categories" },
  { path: "/services", changeFrequency: "daily", priority: 0.85, source: "services" },
  { path: "/deals", changeFrequency: "daily", priority: 0.85, source: "deals" },
  { path: "/seller", changeFrequency: "weekly", priority: 0.75, source: "seller_landing" },
  { path: "/seller/register", changeFrequency: "weekly", priority: 0.7, source: "seller_register" },
  { path: "/b2b", changeFrequency: "weekly", priority: 0.75, source: "b2b_landing" },
  { path: "/b2b/register", changeFrequency: "weekly", priority: 0.7, source: "b2b_register" },
  { path: "/about", changeFrequency: "monthly", priority: 0.5, source: "about" },
  { path: "/contact", changeFrequency: "monthly", priority: 0.6, source: "support_landing" },
  { path: "/privacy-policy", changeFrequency: "monthly", priority: 0.4, source: "policy" },
  { path: "/account-deletion", changeFrequency: "monthly", priority: 0.3, source: "policy" },
  { path: "/refund-return-policy", changeFrequency: "monthly", priority: 0.4, source: "policy" },
  { path: "/seller-policy", changeFrequency: "monthly", priority: 0.4, source: "policy" },
  { path: "/shipping-policy", changeFrequency: "monthly", priority: 0.4, source: "policy" },
  { path: "/terms-and-conditions", changeFrequency: "monthly", priority: 0.4, source: "policy" }
] satisfies SitemapEntry[];

export function absoluteUrl(pathOrUrl?: string | null) {
  if (!pathOrUrl) {
    return siteUrl;
  }
  if (/^https?:\/\//i.test(pathOrUrl)) {
    return pathOrUrl;
  }
  const path = pathOrUrl.startsWith("/") ? pathOrUrl : `/${pathOrUrl}`;
  return `${siteUrl}${path}`;
}

const resolveSeoEntryCached = requestCache(async (entityType: string, entityId: string, routePath: string) => {
  const params = new URLSearchParams();
  if (entityType) {
    params.set("entityType", entityType);
  }
  if (entityId) {
    params.set("entityId", entityId);
  }
  if (routePath) {
    params.set("routePath", routePath);
  }
  if (!params.toString()) {
    return null;
  }

  return safePublicFetch<SeoEntry | null>(`/api/cms/seo/resolve?${params.toString()}`);
});

export async function resolveSeoEntry(query: { entityType?: SeoEntityType; entityId?: string | null | undefined; routePath?: string | null | undefined }) {
  return resolveSeoEntryCached(
    query.entityType ?? "",
    query.entityId ?? "",
    query.routePath ?? "",
  );
}

export async function fetchSitemapEntries() {
  const entries = await safePublicFetch<SitemapEntry[]>("/api/cms/sitemap");
  if (entries?.length) {
    return normalizeSitemapEntries(entries);
  }

  return normalizeSitemapEntries(await fallbackSitemapEntries());
}

export function metadataFromSeo(seo: Partial<SeoEntry> | null | undefined, fallback: SeoFallback): Metadata {
  const title = seo?.metaTitle?.trim() || fallback.title;
  const description = seo?.metaDescription?.trim() || fallback.description;
  const canonical = seo?.canonicalUrl?.trim() || absoluteUrl(fallback.path);
  const ogTitle = seo?.ogTitle?.trim() || title;
  const ogDescription = seo?.ogDescription?.trim() || description;
  const ogImage = resolveManagedImage(seo?.ogImageUrl?.trim() || fallback.imageUrl || undefined);
  const twitterImage = resolveManagedImage(seo?.twitterImageUrl?.trim()) ?? ogImage;

  return {
    title: { absolute: title },
    description,
    alternates: {
      canonical
    },
    robots: robotsFromDirective(seo?.robotsDirective),
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      url: canonical,
      siteName: brandConfig.name,
      type: fallback.type ?? "website",
      ...(ogImage ? { images: [{ url: ogImage, alt: ogTitle }] } : {})
    },
    twitter: {
      card: twitterImage ? "summary_large_image" : "summary",
      title: seo?.twitterTitle?.trim() || ogTitle,
      description: seo?.twitterDescription?.trim() || ogDescription,
      ...(twitterImage ? { images: [twitterImage] } : {})
    }
  };
}

export function robotsFromDirective(directive?: string | null): Metadata["robots"] {
  const normalized = directive?.toLowerCase().replace(/\s/g, "") || "index,follow";
  return {
    index: !normalized.includes("noindex"),
    follow: !normalized.includes("nofollow"),
    googleBot: {
      index: !normalized.includes("noindex"),
      follow: !normalized.includes("nofollow"),
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1
    }
  };
}

export const privatePageMetadata: Metadata = {
  robots: robotsFromDirective("noindex,nofollow")
};

export function isPrivatePath(pathOrUrl: string) {
  const path = pathOrUrl.startsWith("http") ? new URL(pathOrUrl).pathname : pathOrUrl;
  return privateRobotsDisallow.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

export function normalizeSitemapEntries(entries: SitemapEntry[]) {
  const seen = new Set<string>();
  const normalized: SitemapEntry[] = [];

  for (const entry of entries) {
    const path = entry.path.startsWith("http") ? new URL(entry.path).pathname : entry.path;
    const normalizedPath = path.startsWith("/") ? path : `/${path}`;
    if (isPrivatePath(normalizedPath) || seen.has(normalizedPath)) {
      continue;
    }
    seen.add(normalizedPath);
    normalized.push({ ...entry, path: normalizedPath });
  }

  return normalized;
}

export function buildOrganizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": `${siteUrl}/#organization`,
    name: "1HandIndia",
    url: `${siteUrl}/`,
    logo: absoluteUrl("/brand/1handindia_logo.webp")
  };
}

export function buildWebsiteJsonLd(seo?: Partial<SeoEntry> | null) {
  const url = seo?.canonicalUrl || siteUrl;
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": `${siteUrl}/#website`,
    name: brandConfig.name,
    url: url,
    description: seo?.metaDescription || brandConfig.tagline,
    publisher: {
      "@id": `${siteUrl}/#organization`
    },
    potentialAction: {
      "@type": "SearchAction",
      target: `${siteUrl}/search?q={search_term_string}`,
      "query-input": "required name=search_term_string"
    }
  };
}

export function buildGenericJsonLd(seo: Partial<SeoEntry> | null | undefined, fallback: SeoFallback) {
  const type = seo?.structuredDataType || "WebPage";

  if (type === "WebSite") {
    return [buildOrganizationJsonLd(), buildWebsiteJsonLd(seo)];
  }

  if (type === "Organization") {
    return buildOrganizationJsonLd();
  }

  return buildWebPageJsonLd({
    title: seo?.metaTitle?.trim() || fallback.title,
    description: seo?.metaDescription?.trim() || fallback.description,
    path: seo?.canonicalUrl?.trim() || fallback.path,
    pageType: type === "Article" ? "Article" : type === "FAQPage" ? "FAQPage" : "WebPage"
  });
}

export function buildBreadcrumbJsonLd(items: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path)
    }))
  };
}

export function buildProductJsonLd(product: ProductSummary) {
  const image = primaryImage(product);
  const resolvedImage = resolveManagedImage(image);
  const variant = primaryVariant(product) ?? product.variants[0];
  const brandName = productAttributeString(product, "brand") ?? product.seller.storeName;
  const gtin = productAttributeString(product, "gtin");
  const condition = productAttributeString(product, "condition");
  const reviewSummary = product.reviewSummary;

  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description,
    image: resolvedImage ? [resolvedImage] : undefined,
    brand: {
      "@type": "Brand",
      name: brandName
    },
    gtin,
    itemCondition: condition ? productConditionSchemaUrl(condition) : undefined,
    category: product.category.name,
    offers: variant
      ? {
          "@type": "Offer",
          priceCurrency: variant.currency,
          price: (variant.pricePaise / 100).toFixed(2),
          availability: variant.stockQuantity > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
          url: absoluteUrl(`/products/${product.slug}`),
          seller: {
            "@type": "Organization",
            name: product.seller.storeName
          }
        }
      : undefined,
    aggregateRating:
      reviewSummary?.reviewCount && reviewSummary.averageRating
        ? {
            "@type": "AggregateRating",
            ratingValue: reviewSummary.averageRating,
            reviewCount: reviewSummary.reviewCount,
            bestRating: 5,
            worstRating: 1
          }
        : undefined
  };
}

export function productSeoFallbackTitle(product: ProductSummary) {
  return productAttributeString(product, "seoTitle") ?? `${product.name} Online`;
}

export function productSeoFallbackDescription(product: ProductSummary) {
  return productAttributeString(product, "seoDescription") ?? product.description;
}

function productAttributeString(product: ProductSummary, key: string) {
  const value = product.attributes?.[key];
  if (typeof value !== "string") {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed || undefined;
}

function productConditionSchemaUrl(value: string) {
  const normalized = value.toLowerCase();
  if (normalized.includes("refurb")) {
    return "https://schema.org/RefurbishedCondition";
  }
  if (normalized.includes("used")) {
    return "https://schema.org/UsedCondition";
  }

  return "https://schema.org/NewCondition";
}

function resolveManagedImage(value?: string | null) {
  const resolved = resolveImageSource(value);
  return resolved ? absoluteUrl(resolved) : undefined;
}

export function buildStoreJsonLd(store: StoreProfile) {
  const address = store.addresses?.[0];
  const logo = resolveManagedImage(store.profile?.logoUrl);
  const banner = resolveManagedImage(store.profile?.bannerUrl);
  const images = [banner, logo].filter((img): img is string => Boolean(img));
  const reviewSummary = store.reviewSummary;

  return {
    "@context": "https://schema.org",
    "@type": "Store",
    "@id": absoluteUrl(`/stores/${store.slug}#store`),
    name: store.storeName,
    url: absoluteUrl(`/stores/${store.slug}`),
    description: store.profile?.description?.trim() || `Shop products and services from ${store.storeName} on 1HandIndia.`,
    image: images.length > 0 ? images : undefined,
    logo: logo || absoluteUrl("/brand/1handindia_logo.webp"),
    priceRange: "₹₹",
    currenciesAccepted: "INR",
    paymentAccepted: "Cash, Credit Card, Debit Card, UPI, Net Banking",
    address: address
      ? {
          "@type": "PostalAddress",
          streetAddress: address.area || undefined,
          addressLocality: address.city,
          addressRegion: address.state,
          addressCountry: address.countryCode ?? "IN"
        }
      : undefined,
    aggregateRating:
      reviewSummary?.reviewCount && reviewSummary.averageRating
        ? {
            "@type": "AggregateRating",
            ratingValue: reviewSummary.averageRating,
            reviewCount: reviewSummary.reviewCount,
            bestRating: 5,
            worstRating: 1
          }
        : undefined,
    parentOrganization: {
      "@type": "Organization",
      name: brandConfig.name,
      url: siteUrl
    }
  };
}

export function buildWebPageJsonLd(input: { title: string; description: string; path: string; pageType?: "WebPage" | "Article" | "FAQPage" }) {
  return {
    "@context": "https://schema.org",
    "@type": input.pageType ?? "WebPage",
    name: input.title,
    description: input.description,
    url: absoluteUrl(input.path),
    publisher: {
      "@type": "Organization",
      name: brandConfig.name,
      url: siteUrl
    }
  };
}

export const productSeoData = requestCache(async (slug: string) => {
  const product = await safeData(() => getProduct(slug));
  const seo = await resolveSeoEntry({ entityType: "PRODUCT", entityId: product?.id, routePath: `/products/${slug}` });
  return { product, seo };
});

export const categorySeoData = requestCache(async (slug: string) => {
  const category = await safeData(() => getCategory(slug));
  const seo = await resolveSeoEntry({ entityType: "CATEGORY", entityId: category?.id, routePath: `/categories/${slug}` });
  return { category, seo };
});

export const storeSeoData = requestCache(async (slug: string) => {
  const store = await safeData(() => getStoreProfile(slug));
  const seo = await resolveSeoEntry({ entityType: "STORE", entityId: store?.id, routePath: `/stores/${slug}` });
  return { store, seo };
});

export const cmsPageSeoData = requestCache(async (slug: string) => {
  const page = await safeData(() => getCmsPage(slug));
  const seo = await resolveSeoEntry({ entityType: "CMS_PAGE", entityId: page?.id, routePath: `/${slug}` });
  return { page, seo };
});

export async function safeData<T>(loader: () => Promise<T>) {
  try {
    return await loader();
  } catch {
    return null;
  }
}

async function safePublicFetch<T>(path: string) {
  if (skipDefaultLocalApiOnServer) {
    return null;
  }

  const controller =
    !Number.isFinite(apiRequestTimeoutMs) || apiRequestTimeoutMs <= 0
      ? null
      : new AbortController();
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), apiRequestTimeoutMs)
    : null;

  try {
    const requestInit: RequestInit = {
      next: { revalidate: 300 },
      ...(controller?.signal ? { signal: controller.signal } : {}),
    };
    const response = await fetch(`${serverApiBaseUrl()}${path}`, requestInit);
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

async function fallbackSitemapEntries(): Promise<SitemapEntry[]> {
  const [categories, products, stores, pages, services] = await Promise.all([
    safeData(() => listCategories()),
    safeData(() => listProducts({ limit: 1000 })),
    safeData(() => listStores({ limit: 1000 })),
    safePublicFetch<CmsPage[]>("/api/cms/pages"),
    safePublicFetch<{ items: Array<{ slug: string }> }>("/api/services?limit=1000")
  ]);

  return [
    ...staticPublicSitemapEntries,
    ...(categories ?? []).map((category: CategorySummary) => ({ path: `/categories/${category.slug}`, changeFrequency: "daily" as const, priority: 0.85, source: "category" })),
    ...(products?.items ?? []).map((product: ProductSummary) => ({ path: `/products/${product.slug}`, changeFrequency: "daily" as const, priority: 0.8, source: "product" })),
    ...(stores ?? []).map((store: StoreProfile) => ({ path: `/stores/${store.slug}`, changeFrequency: "daily" as const, priority: 0.8, source: "store" })),
    ...(services?.items ?? []).map((service: { slug: string }) => ({ path: `/services/${service.slug}`, changeFrequency: "daily" as const, priority: 0.8, source: "service" })),
    ...(pages ?? []).map((page: CmsPage) => ({ path: `/${page.slug}`, changeFrequency: "monthly" as const, priority: 0.5, source: "cms_page" }))
  ];
}

export const getSeoSettings = requestCache(async () => {
  const fallback = environmentSeoSettings();
  const data = await safePublicFetch<unknown>("/api/settings/seo");
  return data ? normalizeSeoAnalyticsSettings(data, fallback) : fallback;
});

export function normalizeSeoAnalyticsSettings(
  input: unknown,
  fallback: SeoAnalyticsSettings = emptySeoAnalyticsSettings(),
): SeoAnalyticsSettings {
  const settings = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const rawAnalyticsId = stringValue(settings.googleAnalyticsId);
  const rawTagManagerId = stringValue(settings.googleTagManagerId);
  const explicitAdsId = stringValue(settings.googleAdsId);
  const legacyAdsId = [rawAnalyticsId, rawTagManagerId].find((value) => /^AW-[0-9]+$/i.test(value));

  return {
    googleAnalyticsId: googleId(rawAnalyticsId, /^G-[A-Z0-9]+$/i) || fallback.googleAnalyticsId,
    googleSearchConsoleId: searchConsoleToken(settings.googleSearchConsoleId) || fallback.googleSearchConsoleId,
    googleTagManagerId: googleId(rawTagManagerId, /^GTM-[A-Z0-9]+$/i) || fallback.googleTagManagerId,
    googleAdsId: googleId(explicitAdsId, /^AW-[0-9]+$/i) || googleId(legacyAdsId, /^AW-[0-9]+$/i) || fallback.googleAdsId,
  };
}

function environmentSeoSettings(): SeoAnalyticsSettings {
  return normalizeSeoAnalyticsSettings({
    googleAnalyticsId: process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID,
    googleSearchConsoleId: process.env.NEXT_PUBLIC_GOOGLE_SEARCH_CONSOLE_ID ?? process.env.GOOGLE_SEARCH_CONSOLE_ID,
    googleTagManagerId: process.env.NEXT_PUBLIC_GTM_ID,
    googleAdsId: process.env.NEXT_PUBLIC_GOOGLE_ADS_ID,
  });
}

function emptySeoAnalyticsSettings(): SeoAnalyticsSettings {
  return {
    googleAnalyticsId: "",
    googleSearchConsoleId: "",
    googleTagManagerId: "",
    googleAdsId: "",
  };
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function googleId(value: unknown, pattern: RegExp) {
  const normalized = stringValue(value).toUpperCase();
  return pattern.test(normalized) ? normalized : "";
}

function searchConsoleToken(value: unknown) {
  const normalized = stringValue(value);
  return /^[A-Z0-9_-]+$/i.test(normalized) ? normalized : "";
}
