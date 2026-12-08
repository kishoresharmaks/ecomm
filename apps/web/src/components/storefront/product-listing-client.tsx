"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Search } from "lucide-react";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, SectionHeading, cn } from "@indihub/ui";
import { CustomerAuthNotice } from "@/components/auth/customer-auth-notice";
import { useCustomerAuth } from "@/components/auth/indihub-auth-context";
import { useStorefrontLocation } from "@/components/storefront/storefront-location-context";
import {
  addCartItem,
  getCategory,
  listCategories,
  listProducts,
  listStorefrontDeals,
  getCart,
  primaryVariant,
  type CategorySummary,
  type PaginatedProducts,
  type ProductSummary
} from "@/lib/storefront-api";
import { listPublicServices } from "@/lib/service-marketplace-api";
import { ProductCard } from "./product-card";
import { ServiceCard } from "./services-marketplace-client";
import { StorefrontFrame } from "./storefront-frame";
import { StorefrontCategoryCard } from "./storefront-category-card";
import {
  StorefrontEmptyState,
  StorefrontErrorPanel,
  StorefrontNotice,
  StorefrontPageHeader,
  StorefrontSection,
  StorefrontSkeleton,
  storefrontInputClassName,
} from "./storefront-ui";
import { browsingLocationLabel } from "./storefront-location-utils";
import { useStorefrontWishlist } from "./use-storefront-wishlist";

type ProductListingClientProps = {
  mode: "categories" | "category" | "search" | "deals";
  categorySlug?: string;
  initialSearch?: string;
  initialCategories?: CategorySummary[] | undefined;
  initialCategory?: CategorySummary | null | undefined;
  initialProducts?: PaginatedProducts | null | undefined;
};

export function ProductListingClient({
  mode,
  categorySlug,
  initialSearch = "",
  initialCategories,
  initialCategory,
  initialProducts,
}: ProductListingClientProps) {
  const queryClient = useQueryClient();
  const customerAuth = useCustomerAuth();
  const storefrontLocation = useStorefrontLocation();
  const wishlist = useStorefrontWishlist();
  const [search, setSearch] = useState(initialSearch);
  const [submittedSearch, setSubmittedSearch] = useState(initialSearch);
  const [notice, setNotice] = useState<string | null>(null);
  const isSearchMode = mode === "search";

  const categoriesQuery = useQuery({
    queryKey: ["categories"],
    queryFn: listCategories,
    initialData: initialCategories,
    enabled: mode === "categories",
    staleTime: 5 * 60 * 1000,
  });
  const cartQuery = useQuery({
    queryKey: ["cart", customerAuth.authKey],
    queryFn: () => getCart(customerAuth.authHeaders),
    enabled: customerAuth.enabled,
  });
  const cartProductIds = new Set(
    cartQuery.data?.items.map((item) => item.productVariant.product.id) ?? [],
  );
  const categoryQuery = useQuery({
    queryKey: ["category", categorySlug],
    queryFn: () => getCategory(categorySlug ?? ""),
    initialData: initialCategory ?? undefined,
    enabled: Boolean(categorySlug),
    staleTime: 60_000,
  });
  const categoryId = categoryQuery.data?.id;
  const productsQuery = useQuery({
    queryKey: ["products", mode, categoryId, submittedSearch],
    queryFn: () => {
      const query = {
        ...(categoryId ? { categoryId } : {}),
        ...(submittedSearch ? { search: submittedSearch } : {}),
        limit: 24
      };

      return mode === "deals" ? listStorefrontDeals(query) : listProducts(query);
    },
    initialData: submittedSearch === initialSearch && initialProducts ? initialProducts : undefined,
    staleTime: 60_000,
    enabled: mode !== "categories" && !isSearchMode && (mode !== "category" || Boolean(categoryId))
  });
  const servicesQuery = useQuery({
    queryKey: ["public-services", "category", categoryId, submittedSearch],
    queryFn: () =>
      listPublicServices({
        categoryId: categoryId ?? "",
        ...(submittedSearch ? { search: submittedSearch } : {}),
        limit: 24,
      }),
    enabled: mode === "category" && Boolean(categoryId),
  });
  const searchProductsQuery = useInfiniteQuery({
    queryKey: ["products", "cursor", mode, categoryId, submittedSearch],
    queryFn: ({ pageParam }) =>
      listProducts({
        ...(categoryId ? { categoryId } : {}),
        ...(submittedSearch ? { search: submittedSearch } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
        pagination: "cursor",
        limit: 24
      }, customerAuth.authHeaders),
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => lastPage.pageInfo?.nextCursor ?? undefined,
    enabled: isSearchMode
  });
  const addMutation = useMutation({
    mutationFn: (product: ProductSummary) => {
      const variant = primaryVariant(product);
      if (!customerAuth.enabled) {
        throw new Error("Sign in before using cart actions.");
      }
      if (!variant) {
        throw new Error("This product does not have an active variant.");
      }

      return addCartItem(customerAuth.authHeaders, variant.id, 1);
    },
    onSuccess: (_cart, product) => {
      setNotice(`${product.name} added to cart.`);
      void queryClient.invalidateQueries({ queryKey: ["cart", customerAuth.authKey] });
    },
    onError: (error) => {
      setNotice(error instanceof Error ? error.message : "Unable to add product to cart.");
    }
  });

  const title =
    mode === "category"
      ? (categoryQuery.data?.name ?? "Category products")
      : mode === "deals"
        ? "Flash Sale Deals"
        : mode === "search"
          ? "Search products"
          : "All categories";
  const description =
    mode === "category"
      ? (categoryQuery.data?.description ?? "Products available in this category.")
      : mode === "deals"
        ? "Flash sale products and active discounts from marketplace sellers."
        : mode === "search"
          ? "Search live products across marketplace sellers."
          : "Browse the active launch categories managed from the catalogue.";
  const productItems = isSearchMode
    ? (searchProductsQuery.data?.pages.flatMap((page) => page.items) ?? [])
    : (productsQuery.data?.items ?? []);
  const productsLoading = isSearchMode ? searchProductsQuery.isLoading : productsQuery.isLoading;
  const productsError = isSearchMode ? searchProductsQuery.error : productsQuery.error;
  const productsHasError = isSearchMode ? searchProductsQuery.isError : productsQuery.isError;
  const productResultDescription = isSearchMode
    ? submittedSearch
      ? `Showing matching approved products for "${submittedSearch}".`
      : "Showing live marketplace products."
    : `${productsQuery.data?.total ?? 0} ${mode === "deals" ? "deals" : "products"} found.`;
  const serviceItems = servicesQuery.data?.items ?? [];
  const hasServiceResults = mode === "category" && (servicesQuery.isLoading || serviceItems.length > 0 || servicesQuery.isError);
  const showProductEmptyState =
    !productsLoading &&
    !productItems.length &&
    !(mode === "category" && (servicesQuery.isLoading || serviceItems.length > 0));
  const showProductSection =
    mode !== "categories" &&
    !(mode === "category" && !productsLoading && !productItems.length && (servicesQuery.isLoading || serviceItems.length > 0));
  const resultTitle = submittedSearch
    ? `Results for "${submittedSearch}"`
    : mode === "deals"
      ? "Live deals"
      : mode === "category" && hasServiceResults
        ? "Product results"
        : "Product results";

  return (
    <StorefrontFrame>
      <StorefrontPageHeader
        badge="Storefront"
        title={title}
        description={
          <>
            {description}
            {storefrontLocation.source !== "global" ? (
              <>
                <br />
                Products are still shown platform-wide. Hyperlocal stores for{" "}
                <Link href="/stores" className="font-black text-[#163B5C] underline decoration-[#ED3500]/40 underline-offset-4">
                  {browsingLocationLabel(storefrontLocation.activeLocation)}
                </Link>{" "}
                remain available from the store directory.
              </>
            ) : null}
          </>
        }
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            setSubmittedSearch(search.trim());
          }}
          className="flex w-full gap-2"
        >
          <label className="relative flex-1">
            <span className="sr-only">Search catalogue</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#667085]" />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={mode === "category" ? "Search products or services" : "Search products"}
              className={cn(storefrontInputClassName, "pl-10")}
            />
          </label>
          <Button type="submit">
            <Search size={16} /> Search
          </Button>
        </form>
      </StorefrontPageHeader>

      {mode === "categories" ? (
        <StorefrontSection>
          <SectionHeading
            title="Categories"
            description="Browse active departments, then continue into live marketplace products."
          />
          {categoriesQuery.isLoading ? (
            <div className="mt-5 grid gap-4 sm:mt-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {Array.from({ length: 8 }).map((_, index) => (
                <StorefrontSkeleton key={index} className="h-72" />
              ))}
            </div>
          ) : categoriesQuery.isError ? (
            <StorefrontErrorPanel
              className="mt-6"
              error={categoriesQuery.error}
              onRetry={() => void categoriesQuery.refetch()}
            />
          ) : categoriesQuery.data?.length ? (
            <div className="mt-5 grid gap-4 sm:mt-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {categoriesQuery.data.map((category, index) => (
                <StorefrontCategoryCard key={category.id} category={category} variant="directory" priority={index < 4} />
              ))}
            </div>
          ) : (
            <StorefrontEmptyState
              className="mt-5"
              message="No active categories are published yet."
            />
          )}
        </StorefrontSection>
      ) : null}

      {mode === "category" && categoryQuery.data?.children?.length ? (
        <StorefrontSection>
          <SectionHeading
            title="Subcategories"
            description={`Explore subcategories in ${categoryQuery.data.name}`}
          />
          <div className="mt-5 grid gap-4 sm:mt-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {categoryQuery.data.children.map((sub, index) => (
              <StorefrontCategoryCard key={sub.id} category={sub} variant="directory" priority={index < 4} />
            ))}
          </div>
        </StorefrontSection>
      ) : null}

      {showProductSection ? (
        <StorefrontSection>
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <SectionHeading
              title={resultTitle}
              description={productResultDescription}
            />
            {mode === "category" ? (
              <Button asChild variant="outline">
                <Link href="/categories">
                  All categories <ArrowRight size={16} />
                </Link>
              </Button>
            ) : null}
          </div>

          {notice ? (
            <StorefrontNotice className="mt-5">{notice}</StorefrontNotice>
          ) : null}

          <div className="mt-5 grid grid-cols-2 gap-3 sm:mt-6 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {productsLoading || categoryQuery.isLoading ? (
              Array.from({ length: 8 }).map((_, index) => (
                <StorefrontSkeleton key={index} className="h-64 sm:h-80" />
              ))
            ) : productItems.length ? (
              productItems.map((product, index) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  priority={index < 2}
                  onAddToCart={(item) => addMutation.mutate(item)}
                  isAdding={addMutation.isPending}
                  isInCart={cartProductIds.has(product.id)}
                  isWishlisted={wishlist.hasWishlistProduct(product.id)}
                  isWishlistPending={wishlist.isPendingProductId === product.id}
                  {...(customerAuth.enabled
                    ? { onWishlistToggle: async (item: ProductSummary) => { await wishlist.toggleWishlist(item.id); } }
                    : {})}
                />
              ))
            ) : showProductEmptyState ? (
              <StorefrontEmptyState className="col-span-2 md:col-span-3 lg:col-span-full" message="No matching products are live yet." />
            ) : null}
          </div>

          {isSearchMode && searchProductsQuery.hasNextPage ? (
            <div className="mt-8 flex justify-center">
              <Button
                type="button"
                variant="outline"
                onClick={() => void searchProductsQuery.fetchNextPage()}
                disabled={searchProductsQuery.isFetchingNextPage}
              >
                {searchProductsQuery.isFetchingNextPage ? "Loading" : "Load more products"}
                <ArrowRight size={16} />
              </Button>
            </div>
          ) : null}

          {!customerAuth.enabled ? (
            <div className="mt-8">
              <CustomerAuthNotice />
            </div>
          ) : null}

          {productsHasError || categoryQuery.isError ? (
            <StorefrontErrorPanel
              className="mt-6"
              error={(productsError ?? categoryQuery.error) as Error}
              onRetry={() => {
                if (isSearchMode) {
                  void searchProductsQuery.refetch();
                } else {
                  void productsQuery.refetch();
                }
                if (mode === "category") {
                  void categoryQuery.refetch();
                }
              }}
            />
          ) : null}
        </StorefrontSection>
      ) : null}

      {hasServiceResults ? (
        <StorefrontSection>
          <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
            <SectionHeading
              title="Service results"
              description={`${servicesQuery.data?.total ?? 0} services found in this category.`}
            />
            <Button asChild variant="outline">
              <Link href="/services">
                All services <ArrowRight size={16} />
              </Link>
            </Button>
          </div>

          {servicesQuery.isLoading ? (
            <div className="mt-5 grid gap-4 sm:mt-6 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 3 }).map((_, index) => (
                <StorefrontSkeleton key={index} className="h-80" />
              ))}
            </div>
          ) : serviceItems.length ? (
            <div className="mt-5 grid gap-4 sm:mt-6 sm:grid-cols-2 lg:grid-cols-3">
              {serviceItems.map((service) => (
                <ServiceCard key={service.id} service={service} />
              ))}
            </div>
          ) : null}

          {servicesQuery.isError ? (
            <StorefrontErrorPanel
              className="mt-6"
              error={servicesQuery.error}
              onRetry={() => void servicesQuery.refetch()}
              retryLabel="Retry services"
            />
          ) : null}
        </StorefrontSection>
      ) : null}
    </StorefrontFrame>
  );
}
