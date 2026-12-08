"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, Home, Share2, ShoppingCart, Zap } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { buildProductDetailContent } from "@indihub/shared-types";
import { Button, cn } from "@indihub/ui";
import { CustomerAuthNotice } from "@/components/auth/customer-auth-notice";
import { useCustomerAuth } from "@/components/auth/indihub-auth-context";
import { useMarket } from "@/components/market/market-context";
import {
  addCartItem,
  getProduct,
  getReturnPolicySettings,
  isPurchasableVariant,
  listProductReviews,
  primaryImage,
  primaryVariant,
  variantBaseMrp,
  variantBaseOriginalPrice,
  variantBasePrice,
  type ProductImage,
  type ProductSummary,
} from "@/lib/storefront-api";
import { capturePostHogEvent, capturePostHogException, isPostHogConfigured, posthog } from "@/lib/posthog-client";
import { rememberRecentProduct } from "@/lib/recent-products";
import { StorefrontFrame } from "../storefront-frame";
import { StorefrontErrorPanel, StorefrontSkeleton } from "../storefront-ui";
import { useStorefrontWishlist } from "../use-storefront-wishlist";

import { ProductGalleryV2 } from "./product-gallery-v2";
import { ProductInfoCenterV2 } from "./product-info-center-v2";
import { ProductBuyBoxV2 } from "./product-buy-box-v2";
import { ProductSpecificationsV2 } from "./product-specifications-v2";
import { ProductReviewsV2 } from "./product-reviews-v2";

const directCheckoutStorageKey = "indihub.directCheckout.v1";

export function ProductDetailClientV2({
  slug,
  initialProduct,
}: {
  slug: string;
  initialProduct?: ProductSummary | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const customerAuth = useCustomerAuth();
  const market = useMarket();
  const wishlist = useStorefrontWishlist();

  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedImage, setSelectedImage] = useState<ProductImage | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<"success" | "danger">("success");

  const productQuery = useQuery({
    queryKey: ["product", slug],
    queryFn: () => getProduct(slug),
    initialData: initialProduct ?? undefined,
    staleTime: 60_000,
  });
  const product = productQuery.data;

  const fallbackVariant = product ? primaryVariant(product) : null;
  const purchasableVariants = product?.variants.filter(isPurchasableVariant) ?? [];
  const selectedVariant =
    purchasableVariants.find((v) => v.id === selectedVariantId) ?? fallbackVariant;

  const returnPolicyQuery = useQuery({
    queryKey: ["return-policy-settings"],
    queryFn: () => getReturnPolicySettings(),
    staleTime: 60_000,
  });

  const reviewsQuery = useQuery({
    queryKey: ["product-reviews", product?.id],
    queryFn: () => {
      if (!product) throw new Error("Product loading");
      return listProductReviews(product.id, { limit: 5 });
    },
    enabled: Boolean(product?.id),
  });

  const reviewSummary = reviewsQuery.data?.summary ?? product?.reviewSummary ?? null;
  const reviewCount = reviewSummary?.reviewCount ?? 0;
  const averageRating = reviewSummary?.averageRating ?? null;

  const selectedBasePrice = variantBasePrice(selectedVariant);
  const selectedBaseMrp = variantBaseMrp(selectedVariant);
  const selectedBaseOriginalPrice = variantBaseOriginalPrice(selectedVariant);
  const originalDealPrice =
    selectedBaseOriginalPrice && selectedBasePrice && selectedBaseOriginalPrice > selectedBasePrice
      ? selectedBaseOriginalPrice
      : null;

  const activeDeal = selectedVariant?.activeDeal ?? product?.activeDeal ?? null;
  const discountPercent = activeDeal
    ? activeDeal.discountBps / 100
    : selectedBaseMrp && selectedBasePrice && selectedBaseMrp > selectedBasePrice
      ? Math.round(((selectedBaseMrp - selectedBasePrice) / selectedBaseMrp) * 100)
      : null;

  const productDetails = product
    ? buildProductDetailContent(product, selectedVariant)
    : { highlights: [], sections: [] };

  const isWishlisted = product ? wishlist.hasWishlistProduct(product.id) : false;
  const isWishlistPending = product ? wishlist.isPendingProductId === product.id : false;

  useEffect(() => {
    if (product) {
      rememberRecentProduct(product);
      if (isPostHogConfigured()) {
        const priceVal = selectedBasePrice ? selectedBasePrice / 100 : 0;
        posthog.capture("product_viewed", {
          product_id: product.id,
          product_name: product.name,
          category: product.category?.name ?? "",
          price: priceVal,
          currency: "INR",
          theme: "V2",
        });
      }
    }
  }, [product?.id]);

  const addMutation = useMutation({
    mutationFn: async () => {
      if (!product) throw new Error("Product loading.");
      if (!customerAuth.enabled) throw new Error("Sign in before using cart actions.");
      if (product.listingMode === "ENQUIRY_ONLY") {
        throw new Error("This listing is enquiry-only. Contact the seller instead.");
      }
      if (!selectedVariant) throw new Error("Select an active product variant.");

      return addCartItem(customerAuth.authHeaders, selectedVariant.id, quantity);
    },
    onSuccess: () => {
      if (product && isPostHogConfigured()) {
        const priceVal = selectedBasePrice ? selectedBasePrice / 100 : 0;
        posthog.capture("add_to_cart", {
          product_id: product.id,
          product_name: product.name,
          price: priceVal,
          quantity,
          currency: "INR",
          theme: "V2",
        });
      }
      capturePostHogEvent("product_added_to_cart", {
        product_id: product?.id,
        variant_id: selectedVariant?.id,
        category_id: product?.category.id,
        quantity,
        unit_price: selectedBasePrice,
        currency: selectedVariant?.baseCurrency ?? "INR",
        listing_mode: product?.listingMode,
      });
      setNoticeTone("success");
      setNotice("Product added to cart.");
      void queryClient.invalidateQueries({ queryKey: ["cart", customerAuth.authKey] });
    },
    onError: (error) => {
      capturePostHogException(error);
      setNoticeTone("danger");
      setNotice(error instanceof Error ? error.message : "Unable to add product to cart.");
    },
  });

  async function handleWishlistToggle() {
    if (!product) return;
    try {
      const action = await wishlist.toggleWishlist(product.id);
      setNoticeTone("success");
      setNotice(action === "add" ? "Product saved to wishlist." : "Product removed from wishlist.");
    } catch (error) {
      setNoticeTone("danger");
      setNotice(error instanceof Error ? error.message : "Unable to update wishlist.");
    }
  }

  function handleBuyNow() {
    if (!product || !selectedVariant) return;
    const directCheckoutUrl = `/checkout?directProductVariantId=${encodeURIComponent(selectedVariant.id)}&directQuantity=${quantity}` as Route;
    try {
      window.sessionStorage.setItem(
        directCheckoutStorageKey,
        JSON.stringify({
          variantId: selectedVariant.id,
          quantity,
          productName: product.name,
          productSlug: product.slug,
          imageUrl: selectedImage?.url ?? primaryImage(product),
          sellerName: product.seller.storeName,
          variantName: selectedVariant.variantName ?? null,
          pricePaise: selectedBasePrice,
          currency: selectedVariant.baseCurrency ?? "INR",
        }),
      );
    } catch {
      // Direct URL fallback
    }
    router.push(directCheckoutUrl);
  }

  async function handleShare() {
    if (!product) return;
    const shareUrl = `${window.location.origin}/products/${product.slug}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: product.name,
          text: `${product.name} on 1HandIndia`,
          url: shareUrl,
        });
        return;
      } catch {
        // clipboard fallback
      }
    }
    await navigator.clipboard.writeText(shareUrl);
    setNoticeTone("success");
    setNotice("Product link copied.");
  }

  return (
    <StorefrontFrame>
      {/* Toast Alert */}
      {notice ? (
        <div
          className={cn(
            "fixed right-4 top-28 z-[150] w-[min(360px,calc(100vw-2rem))] rounded-xl border p-4 text-xs font-bold shadow-lg transition-all md:right-8",
            noticeTone === "danger"
              ? "border-[#F5B7B7] bg-[#FDECEC] text-[#8A1F1F]"
              : "border-[#BFEAD9] bg-[#E9F7F1] text-[#064C35]",
          )}
        >
          <div className="flex items-center justify-between">
            <span>{notice}</span>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="ml-2 font-black text-gray-500 hover:text-black"
            >
              ✕
            </button>
          </div>
        </div>
      ) : null}

      {productQuery.isLoading ? (
        <section className="mx-auto max-w-[1440px] px-4 py-8 md:px-6 lg:px-10">
          <StorefrontSkeleton className="h-[600px] w-full rounded-2xl bg-white" />
        </section>
      ) : product ? (
        <>
          {/* Top Breadcrumb Navigation */}
          <nav aria-label="Breadcrumb" className="mx-auto max-w-[1440px] px-4 pt-4 pb-2 md:px-6 lg:px-10">
            <div className="hidden items-center gap-2 text-xs font-semibold text-[#667085] md:flex">
              <Link href="/" className="inline-flex items-center gap-1 transition hover:text-[#ED3500]">
                <Home className="h-3.5 w-3.5" /> Home
              </Link>
              <span>/</span>
              <Link href={`/categories/${product.category.slug}` as Route} className="transition hover:text-[#ED3500]">
                {product.category.name}
              </Link>
              <span>/</span>
              <span className="font-bold text-[#1F2933] line-clamp-1">{product.name}</span>
            </div>
            <Button asChild variant="ghost" size="sm" className="md:hidden -ml-2 text-xs">
              <Link href={`/categories/${product.category.slug}` as Route}>
                <ArrowLeft size={14} className="mr-1" /> {product.category.name}
              </Link>
            </Button>
          </nav>

          {/* Amazon-Inspired 3-Column Desktop Hero Layout */}
          <main className="mx-auto max-w-[1440px] px-4 py-4 md:px-6 lg:px-10">
            <div className="grid gap-6 lg:grid-cols-[minmax(0,40%)_minmax(0,38%)_minmax(280px,22%)] xl:gap-8">
              {/* Column 1: Multi-Image Gallery with Vertical Rail & Hover Zoom */}
              <div className="min-w-0">
                <ProductGalleryV2
                  product={product}
                  selectedImage={selectedImage}
                  onSelectImage={setSelectedImage}
                  discountPercent={discountPercent}
                  activeDeal={activeDeal}
                />
              </div>

              {/* Column 2: Center Info, Ratings, Pricing, Variants & Highlights */}
              <div className="min-w-0">
                <ProductInfoCenterV2
                  product={product}
                  selectedVariant={selectedVariant}
                  onSelectVariant={setSelectedVariantId}
                  selectedBasePrice={selectedBasePrice}
                  selectedBaseMrp={selectedBaseMrp}
                  originalDealPrice={originalDealPrice}
                  discountPercent={discountPercent}
                  activeDeal={activeDeal}
                  reviewCount={reviewCount}
                  averageRating={averageRating}
                  highlights={productDetails.highlights}
                />

                <div className="mt-4 flex items-center gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => void handleShare()}
                    className="text-xs font-bold text-[#667085] hover:text-[#1F2933]"
                  >
                    <Share2 className="h-3.5 w-3.5 mr-1" /> Share this product
                  </Button>
                </div>

                {!customerAuth.enabled ? (
                  <div className="mt-5">
                    <CustomerAuthNotice />
                  </div>
                ) : null}
              </div>

              {/* Column 3: The Sticky Buy Box */}
              <div className="min-w-0">
                <div className="sticky top-24">
                  <ProductBuyBoxV2
                    product={product}
                    selectedVariant={selectedVariant}
                    selectedBasePrice={selectedBasePrice}
                    quantity={quantity}
                    onQuantityChange={setQuantity}
                    onAddToCart={() => addMutation.mutate()}
                    onBuyNow={handleBuyNow}
                    isAddingToCart={addMutation.isPending}
                    isWishlisted={isWishlisted}
                    isWishlistPending={isWishlistPending}
                    onToggleWishlist={() => void handleWishlistToggle()}
                    returnPolicy={returnPolicyQuery.data}
                  />
                </div>
              </div>
            </div>

            {/* Below The Fold: Technical Specifications & Product Description */}
            <div className="mt-10 space-y-8">
              <ProductSpecificationsV2
                description={product.description}
                sections={productDetails.sections}
              />

              <ProductReviewsV2
                reviews={reviewsQuery.data}
                isLoading={reviewsQuery.isLoading}
              />
            </div>
          </main>

          {/* Sticky Mobile Bottom Bar (visible on < 1024px) */}
          <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#E5E7EB] bg-white p-3 shadow-lg lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-xs font-black text-[#1F2933]">{product.name}</p>
                <p className="text-sm font-black text-[#ED3500]">
                  {market.format(selectedBasePrice)}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {product.listingMode !== "ENQUIRY_ONLY" ? (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={!selectedVariant || !selectedVariant.stockQuantity || addMutation.isPending}
                      onClick={() => addMutation.mutate()}
                      className="rounded-full bg-[#ED3500] text-xs text-white"
                    >
                      <ShoppingCart size={14} className="mr-1" />
                      Add to Cart
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!selectedVariant || !selectedVariant.stockQuantity}
                      onClick={handleBuyNow}
                      className="rounded-full border-[#ED3500] text-xs text-[#ED3500]"
                    >
                      <Zap size={14} className="mr-1" />
                      Buy Now
                    </Button>
                  </>
                ) : (
                  <Button asChild size="sm" className="rounded-full bg-[#ED3500] text-xs text-white">
                    <Link href={`/b2b/enquiries/new?productId=${encodeURIComponent(product.id)}` as Route}>
                      Enquire Now
                    </Link>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </>
      ) : null}

      {productQuery.isError ? (
        <section className="mx-auto max-w-[1440px] px-4 py-12 md:px-6 lg:px-10">
          <StorefrontErrorPanel error={productQuery.error} onRetry={() => void productQuery.refetch()} />
        </section>
      ) : null}
    </StorefrontFrame>
  );
}
