"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@indihub/ui";
import { useCustomerAuth } from "@/components/auth/indihub-auth-context";
import {
  addCartItem,
  getStoreProfile,
  listProducts,
  listSellerReviews,
  primaryVariant,
  type PaginatedProducts,
  type ProductSummary,
  type StoreProfile,
} from "@/lib/storefront-api";
import { listPublicServices } from "@/lib/service-marketplace-api";
import { StorefrontFrame } from "../storefront-frame";
import { StorefrontErrorPanel, StorefrontSkeleton } from "../storefront-ui";
import { useStorefrontWishlist } from "../use-storefront-wishlist";
import { StoreHeroV2 } from "./store-hero-v2";
import { StoreStatsV2 } from "./store-stats-v2";
import { StoreNavV2, type StoreNavTab } from "./store-nav-v2";
import { StoreCategoriesV2, type StoreCategoryItem } from "./store-categories-v2";
import { StoreCatalogueV2 } from "./store-catalogue-v2";
import { StoreServicesV2 } from "./store-services-v2";
import { StoreAboutV2 } from "./store-about-v2";
import { StoreReviewsV2 } from "./store-reviews-v2";

type StoreProfileClientV2Props = {
  slug: string;
  initialStore?: StoreProfile | null;
  initialProducts?: PaginatedProducts | null;
};

export function StoreProfileClientV2({ slug, initialStore, initialProducts }: StoreProfileClientV2Props) {
  const queryClient = useQueryClient();
  const customerAuth = useCustomerAuth();
  const wishlist = useStorefrontWishlist();
  const searchParams = useSearchParams();

  // Tab State with URL query sync
  const initialTab = (searchParams.get("tab") as StoreNavTab) || "products";
  const [activeTab, setActiveTab] = useState<StoreNavTab>(
    ["products", "categories", "services", "about", "reviews"].includes(initialTab) ? initialTab : "products",
  );
  const [selectedCategoryId, setSelectedCategoryId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [addingProductId, setAddingProductId] = useState<string | null>(null);

  // Sync tab changes with URL query parameter
  const handleTabChange = (newTab: StoreNavTab) => {
    setActiveTab(newTab);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (newTab === "products") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", newTab);
      }
      window.history.replaceState({}, "", url.toString());
    }
  };

  // Queries
  const storeQuery = useQuery({
    queryKey: ["store-profile", slug],
    queryFn: () => getStoreProfile(slug),
    initialData: initialStore ?? undefined,
    staleTime: 60_000,
    retry: false,
  });

  const storeId = storeQuery.data?.id;

  const productsQuery = useQuery({
    queryKey: ["products", "store", storeId],
    queryFn: () => listProducts({ sellerId: storeId ?? "", limit: 100 }),
    initialData: initialProducts ?? undefined,
    staleTime: 60_000,
    enabled: Boolean(storeId),
  });

  const servicesQuery = useQuery({
    queryKey: ["public-services", "store", storeId],
    queryFn: () => listPublicServices({ sellerId: storeId ?? "", limit: 12 }),
    enabled: Boolean(storeId),
  });

  const reviewsQuery = useQuery({
    queryKey: ["seller-reviews", storeId],
    queryFn: () => listSellerReviews(storeId ?? "", { limit: 20 }),
    enabled: Boolean(storeId),
  });

  // Extract categories dynamically from seller's genuine products
  const products = productsQuery.data?.items ?? [];
  const categories: StoreCategoryItem[] = useMemo(() => {
    const map = new Map<string, StoreCategoryItem>();
    for (const p of products) {
      if (!p.category) continue;
      const existing = map.get(p.category.id);
      if (existing) {
        existing.productCount += 1;
      } else {
        map.set(p.category.id, {
          id: p.category.id,
          name: p.category.name,
          slug: p.category.slug,
          productCount: 1,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.productCount - a.productCount);
  }, [products]);

  // Cart Mutation
  const addMutation = useMutation({
    mutationFn: async (product: ProductSummary) => {
      const variant = primaryVariant(product);
      if (!customerAuth.enabled) {
        throw new Error("Sign in before adding items to cart.");
      }
      if (!variant) {
        throw new Error("This product does not have an active variant.");
      }
      setAddingProductId(product.id);
      return addCartItem(customerAuth.authHeaders, variant.id, 1);
    },
    onSuccess: (_cart, product) => {
      setNotice(`${product.name} added to cart.`);
      void queryClient.invalidateQueries({ queryKey: ["cart", customerAuth.authKey] });
    },
    onError: (error) => {
      setNotice(error instanceof Error ? error.message : "Unable to add product to cart.");
    },
    onSettled: () => {
      setAddingProductId(null);
    },
  });

  const handleWishlistToggle = async (product: ProductSummary) => {
    try {
      const action = await wishlist.toggleWishlist(product.id);
      setNotice(action === "add" ? `${product.name} saved to wishlist.` : `${product.name} removed from wishlist.`);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to update wishlist.");
    }
  };

  const store = storeQuery.data;
  const productCount = store?._count?.products ?? products.length;
  const services = servicesQuery.data?.items ?? [];
  const reviewCount = store?.reviewSummary?.reviewCount ?? reviewsQuery.data?.total ?? 0;

  return (
    <StorefrontFrame>
      <div className="min-h-[calc(100svh-69px)] bg-[#FFFCFB] pb-16">
        <main className="mx-auto max-w-7xl px-4 py-4 sm:px-6 sm:py-6 lg:px-8 space-y-6">
          {/* Breadcrumb / Back button */}
          <div className="flex items-center justify-between">
            <Button asChild variant="ghost" size="sm" className="rounded-full text-[#475467] hover:text-[#ED3500]">
              <Link href="/search">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to products</span>
              </Link>
            </Button>
          </div>

          {/* Toast Notification */}
          {notice ? (
            <div className="flex items-center justify-between rounded-xl border border-[#BFEAD9] bg-[#E9F7F1] p-3.5 text-xs font-semibold text-[#064C35] shadow-sm">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#0F8A5F]" />
                <span>{notice}</span>
              </div>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-xs font-bold text-[#064C35] hover:underline"
              >
                Dismiss
              </button>
            </div>
          ) : null}

          {/* Store Loading Skeleton */}
          {storeQuery.isLoading ? (
            <div className="space-y-6">
              <StorefrontSkeleton className="h-64 rounded-[28px] bg-white" />
              <StorefrontSkeleton className="h-28 rounded-2xl bg-white" />
            </div>
          ) : null}

          {/* Error State */}
          {storeQuery.isError ? (
            <StorefrontErrorPanel
              error={storeQuery.error instanceof Error ? storeQuery.error : new Error("Store profile unavailable")}
              onRetry={() => void storeQuery.refetch()}
            />
          ) : null}

          {/* Active Store Profile */}
          {store ? (
            <div className="space-y-6">
              {/* Hero Section (Store logo, owner name, badges, description, share) */}
              <StoreHeroV2
                store={store}
                productCount={productCount}
                onNotice={setNotice}
              />

              {/* Statistics Strip */}
              <StoreStatsV2 store={store} productCount={productCount} />

              {/* Store Navigation Bar */}
              <StoreNavV2
                activeTab={activeTab}
                onTabChange={handleTabChange}
                productCount={productCount}
                categoryCount={categories.length}
                serviceCount={services.length}
                reviewCount={reviewCount}
              />

              {/* Tab: All Products */}
              {activeTab === "products" ? (
                <div className="space-y-6">
                  {/* Category Chips Bar */}
                  {categories.length > 0 ? (
                    <StoreCategoriesV2
                      categories={categories}
                      selectedCategoryId={selectedCategoryId}
                      onSelectCategory={setSelectedCategoryId}
                    />
                  ) : null}

                  {/* Product Catalogue */}
                  <StoreCatalogueV2
                    products={products}
                    categories={categories}
                    isLoading={productsQuery.isLoading}
                    isError={productsQuery.isError}
                    onRetry={() => void productsQuery.refetch()}
                    selectedCategoryId={selectedCategoryId}
                    onSelectCategory={setSelectedCategoryId}
                    onAddToCart={(p) => addMutation.mutate(p)}
                    addingProductId={addingProductId}
                    isWishlisted={(id) => wishlist.hasWishlistProduct(id)}
                    onWishlistToggle={handleWishlistToggle}
                  />
                </div>
              ) : null}

              {/* Tab: Categories */}
              {activeTab === "categories" ? (
                <div className="space-y-6">
                  <div className="flex items-center justify-between">
                    <div>
                      <h2 className="text-xl font-black text-[#1F2933]">Store Categories</h2>
                      <p className="mt-1 text-xs text-[#667085]">
                        Browse products grouped by category in this store.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                    {categories.map((cat) => (
                      <div
                        key={cat.id}
                        onClick={() => {
                          setSelectedCategoryId(cat.id);
                          handleTabChange("products");
                        }}
                        className="group flex cursor-pointer flex-col justify-between rounded-2xl border border-[#E5E7EB] bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-[#ED3500] hover:shadow-md"
                      >
                        <div>
                          <h3 className="text-base font-black text-[#1F2933] group-hover:text-[#ED3500]">
                            {cat.name}
                          </h3>
                          <p className="mt-1 text-xs font-semibold text-[#667085]">
                            {cat.productCount} {cat.productCount === 1 ? "product" : "products"}
                          </p>
                        </div>
                        <span className="mt-4 inline-flex items-center text-xs font-bold text-[#ED3500] group-hover:underline">
                          View products →
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Tab: Services */}
              {activeTab === "services" ? (
                <StoreServicesV2 services={services} isLoading={servicesQuery.isLoading} />
              ) : null}

              {/* Tab: About Store */}
              {activeTab === "about" ? <StoreAboutV2 store={store} /> : null}

              {/* Tab: Reviews */}
              {activeTab === "reviews" ? (
                <StoreReviewsV2
                  summary={store.reviewSummary}
                  reviews={reviewsQuery.data}
                  isLoading={reviewsQuery.isLoading}
                />
              ) : null}
            </div>
          ) : null}
        </main>
      </div>
    </StorefrontFrame>
  );
}
