"use client";

import { useMemo, useState } from "react";
import { Filter, RotateCcw, Search, X } from "lucide-react";
import { Button, cn } from "@indihub/ui";
import type { ProductSummary } from "@/lib/storefront-api";
import { ProductCard } from "../product-card";
import { StorefrontSkeleton } from "../storefront-ui";
import { primaryVariant, variantBasePrice } from "@/lib/storefront-api";
import type { StoreCategoryItem } from "./store-categories-v2";

type SortOption = "featured" | "newest" | "price_asc" | "price_desc";

type StoreCatalogueV2Props = {
  products: ProductSummary[];
  categories: StoreCategoryItem[];
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
  onAddToCart?: (product: ProductSummary) => void;
  addingProductId?: string | null;
  isWishlisted?: (productId: string) => boolean;
  onWishlistToggle?: (product: ProductSummary) => Promise<void>;
};

export function StoreCatalogueV2({
  products,
  categories,
  isLoading = false,
  isError = false,
  onRetry,
  selectedCategoryId,
  onSelectCategory,
  onAddToCart,
  addingProductId,
  isWishlisted,
  onWishlistToggle,
}: StoreCatalogueV2Props) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<SortOption>("featured");
  const [inStockOnly, setInStockOnly] = useState(false);

  // Filter & Sort Logic
  const filteredProducts = useMemo(() => {
    let result = [...products];

    // Category filter
    if (selectedCategoryId) {
      result = result.filter((p) => p.category?.id === selectedCategoryId);
    }

    // Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.category?.name.toLowerCase().includes(q) ||
          p.description?.toLowerCase().includes(q),
      );
    }

    // Availability filter
    if (inStockOnly) {
      result = result.filter((p) => {
        const variant = primaryVariant(p);
        return variant && variant.stockQuantity > 0;
      });
    }

    // Sorting
    switch (sortBy) {
      case "newest":
        result.sort((a, b) => {
          const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
          const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
          return dateB - dateA;
        });
        break;
      case "price_asc":
        result.sort((a, b) => {
          const priceA = variantBasePrice(primaryVariant(a)) ?? 0;
          const priceB = variantBasePrice(primaryVariant(b)) ?? 0;
          return priceA - priceB;
        });
        break;
      case "price_desc":
        result.sort((a, b) => {
          const priceA = variantBasePrice(primaryVariant(a)) ?? 0;
          const priceB = variantBasePrice(primaryVariant(b)) ?? 0;
          return priceB - priceA;
        });
        break;
      case "featured":
      default:
        // Default backend order
        break;
    }

    return result;
  }, [products, selectedCategoryId, searchQuery, inStockOnly, sortBy]);

  const hasActiveFilters = Boolean(selectedCategoryId || searchQuery.trim() || inStockOnly);

  function handleClearFilters() {
    setSearchQuery("");
    onSelectCategory(null);
    setInStockOnly(false);
    setSortBy("featured");
  }

  return (
    <section aria-label="Store products catalogue" className="space-y-6">
      {/* Search, Filter & Sort Controls Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-4">
        {/* Search inside store */}
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#98A2B3]" aria-hidden="true" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products in this store..."
            className="w-full rounded-full border border-[#D0D5DD] bg-[#FAFAFA] py-2 pl-10 pr-9 text-xs font-semibold text-[#1F2933] placeholder:text-[#98A2B3] focus:border-[#ED3500] focus:bg-white focus:outline-none focus:ring-1 focus:ring-[#ED3500] sm:text-sm"
          />
          {searchQuery ? (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#98A2B3] hover:text-[#1F2933]"
              aria-label="Clear search"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {/* Filter controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Category Dropdown (for compact view) */}
          {categories.length > 0 ? (
            <div className="relative">
              <select
                value={selectedCategoryId ?? ""}
                onChange={(e) => onSelectCategory(e.target.value || null)}
                className="h-9 rounded-full border border-[#D0D5DD] bg-white px-3 text-xs font-bold text-[#344054] focus:border-[#ED3500] focus:outline-none sm:text-xs"
                aria-label="Filter by category"
              >
                <option value="">All Categories ({products.length})</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name} ({cat.productCount})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {/* Availability Toggle */}
          <button
            type="button"
            onClick={() => setInStockOnly(!inStockOnly)}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition",
              inStockOnly
                ? "border-[#ED3500] bg-[#FFF0EC] text-[#ED3500]"
                : "border-[#D0D5DD] bg-white text-[#344054] hover:bg-[#F9FAFB]",
            )}
          >
            <Filter className="h-3.5 w-3.5" aria-hidden="true" />
            <span>In Stock</span>
          </button>

          {/* Sort Dropdown */}
          <div className="relative">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="h-9 rounded-full border border-[#D0D5DD] bg-white px-3 text-xs font-bold text-[#344054] focus:border-[#ED3500] focus:outline-none sm:text-xs"
              aria-label="Sort products"
            >
              <option value="featured">Sort: Featured</option>
              <option value="newest">Sort: Newest</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>
          </div>
        </div>
      </div>

      {/* Results Header */}
      <div className="flex items-center justify-between px-1">
        <p className="text-xs font-bold uppercase tracking-wider text-[#667085]">
          {isLoading
            ? "Loading products..."
            : `Showing ${filteredProducts.length} ${filteredProducts.length === 1 ? "product" : "products"}`}
        </p>

        {hasActiveFilters ? (
          <button
            type="button"
            onClick={handleClearFilters}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#ED3500] hover:underline"
          >
            <RotateCcw className="h-3 w-3" />
            Reset all filters
          </button>
        ) : null}
      </div>

      {/* Loading Skeletons */}
      {isLoading ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }).map((_, idx) => (
            <StorefrontSkeleton key={idx} className="h-80 rounded-2xl bg-white" />
          ))}
        </div>
      ) : null}

      {/* Error State */}
      {isError && !isLoading ? (
        <div className="rounded-2xl border border-[#FEE4E2] bg-[#FEF3F2] p-8 text-center">
          <p className="text-sm font-bold text-[#B42318]">Failed to load store products.</p>
          <p className="mt-1 text-xs text-[#7A271A]">There was an error loading the product catalogue.</p>
          {onRetry ? (
            <Button type="button" size="sm" onClick={onRetry} className="mt-4 rounded-full">
              Retry
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Empty State */}
      {!isLoading && !isError && filteredProducts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D0D5DD] bg-white p-12 text-center">
          <p className="text-base font-black text-[#1F2933]">No products match your criteria</p>
          <p className="mt-1 text-xs text-[#667085]">
            {hasActiveFilters
              ? "Try clearing your search terms or filters to see all products in this store."
              : "This store currently has no active products listed."}
          </p>
          {hasActiveFilters ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleClearFilters}
              className="mt-4 rounded-full border-[#FFD1C4] text-[#ED3500] hover:bg-[#FFF0EC]"
            >
              Clear filters
            </Button>
          ) : null}
        </div>
      ) : null}

      {/* Product Grid */}
      {!isLoading && !isError && filteredProducts.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {filteredProducts.map((product, index) => {
            const isAdding = addingProductId === product.id;
            const wishlisted = isWishlisted ? isWishlisted(product.id) : false;

            return (
              <ProductCard
                key={product.id}
                product={product}
                priority={index < 2}
                {...(onAddToCart ? { onAddToCart } : {})}
                isAdding={isAdding}
                isWishlisted={wishlisted}
                {...(onWishlistToggle ? { onWishlistToggle } : {})}
              />
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
