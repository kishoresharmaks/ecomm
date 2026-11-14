"use client";

import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Barcode,
  CircleAlert,
  CreditCard,
  FileCheck2,
  FilePlus2,
  Headphones,
  Heart,
  Home,
  Info,
  Layers,
  PackageCheck,
  RefreshCcw,
  Share2,
  ShieldCheck,
  ShoppingCart,
  SlidersHorizontal,
  Tag,
  Truck,
  Zap,
  Star,
  Store,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { buildProductDetailContent } from "@indihub/shared-types";
import { Button, SectionHeading, cn } from "@indihub/ui";
import { CustomerAuthNotice } from "@/components/auth/customer-auth-notice";
import { useCustomerAuth } from "@/components/auth/indihub-auth-context";
import { customerSignInRequiredMessage, useCustomerSignInGate } from "@/components/auth/use-customer-sign-in-gate";
import { useMarket } from "@/components/market/market-context";
import {
  addCartItem,
  formatMoney,
  getProduct,
  isPurchasableVariant,
  listProductReviews,
  primaryImage,
  primaryVariant,
  variantBaseMrp,
  variantBaseOriginalPrice,
  variantBasePrice,
  type PaginatedProductReviews,
  type ProductSummary,
  type ProductVariant,
} from "@/lib/storefront-api";
import { capturePostHogEvent, capturePostHogException, isPostHogConfigured, posthog } from "@/lib/posthog-client";
import { rememberRecentProduct } from "@/lib/recent-products";
import { StorefrontFrame } from "./storefront-frame";
import { StorefrontImage } from "./storefront-image";
import { getStorefrontStockStatus } from "./storefront-stock-status";
import {
  StorefrontErrorPanel,
  StorefrontQuantityStepper,
  StorefrontSkeleton,
} from "./storefront-ui";
import { useStorefrontWishlist } from "./use-storefront-wishlist";

const directCheckoutStorageKey = "indihub.directCheckout.v1";

export function ProductDetailClient({
  slug,
  initialProduct,
}: {
  slug: string;
  initialProduct?: ProductSummary | null;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const customerAuth = useCustomerAuth();
  const requireCustomerSignIn = useCustomerSignInGate();
  const market = useMarket();
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [selectedImageId, setSelectedImageId] = useState<string | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeTone, setNoticeTone] = useState<"success" | "danger">("success");
  const [noticeVisible, setNoticeVisible] = useState(false);
  const wishlist = useStorefrontWishlist();

  const productQuery = useQuery({
    queryKey: ["product", slug],
    queryFn: () => getProduct(slug),
    initialData: initialProduct ?? undefined,
  });
  const product = productQuery.data;
  const fallbackVariant = product ? primaryVariant(product) : null;
  const purchasableVariants = product?.variants.filter(isPurchasableVariant) ?? [];
  const selectedVariant = purchasableVariants.find((variant) => variant.id === selectedVariantId) ?? fallbackVariant;
  const galleryImages = product ? [...product.images].sort((first, second) => (first.sortOrder ?? 0) - (second.sortOrder ?? 0)) : [];
  const hasGalleryThumbnails = galleryImages.length > 1;
  const selectedImage = galleryImages.find((image) => image.id === selectedImageId) ?? galleryImages.find((image) => image.isPrimary) ?? galleryImages[0] ?? null;
  const imageUrl = selectedImage?.url ?? (product ? primaryImage(product) : null);
  const hasStock = Boolean(selectedVariant && selectedVariant.stockQuantity > 0);
  const stockStatus = getStorefrontStockStatus(selectedVariant?.stockQuantity);
  const isWishlisted = product ? wishlist.hasWishlistProduct(product.id) : false;
  const isWishlistPending = product ? wishlist.isPendingProductId === product.id : false;
  const listingMode = product?.listingMode ?? "CART";
  const isEnquiryOnly = listingMode === "ENQUIRY_ONLY";
  const canAddToCart = listingMode !== "ENQUIRY_ONLY";
  const purchaseModeBadge = publicPurchaseModeLabel(listingMode);
  const productDetails = product
    ? buildProductDetailContent(product, selectedVariant)
    : { highlights: [], sections: [] };
  const serviceHighlights = productServiceHighlights();
  const activeDeal = selectedVariant?.activeDeal ?? product?.activeDeal ?? null;
  const reviewsQuery = useQuery({
    queryKey: ["product-reviews", product?.id],
    queryFn: () => {
      if (!product) {
        throw new Error("Product is still loading.");
      }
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
  const discountPercent =
    activeDeal
      ? activeDeal.discountBps / 100
      : selectedBaseMrp && selectedBasePrice && selectedBaseMrp > selectedBasePrice
      ? Math.round(((selectedBaseMrp - selectedBasePrice) / selectedBaseMrp) * 100)
      : null;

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
        });
      }
    }
  }, [product?.id]);

  useEffect(() => {
    if (!notice) {
      setNoticeVisible(false);
      return;
    }

    setNoticeVisible(true);
    const closeTimer = window.setTimeout(() => setNoticeVisible(false), 2600);
    const clearTimer = window.setTimeout(() => setNotice(null), 3000);
    return () => {
      window.clearTimeout(closeTimer);
      window.clearTimeout(clearTimer);
    };
  }, [notice]);

  const addMutation = useMutation({
    mutationFn: (variantId: string) => addCartItem(customerAuth.authHeaders, variantId, quantity),
    onSuccess: () => {
      if (product && isPostHogConfigured()) {
        const priceVal = selectedBasePrice ? selectedBasePrice / 100 : 0;
        posthog.capture("add_to_cart", {
          product_id: product.id,
          product_name: product.name,
          price: priceVal,
          quantity,
          currency: "INR",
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

  function handleAddToCart() {
    if (!product) {
      setNoticeTone("danger");
      setNotice("Product is still loading.");
      return;
    }
    if (!requireCustomerSignIn("product_detail")) {
      setNoticeTone("danger");
      setNotice(customerSignInRequiredMessage);
      return;
    }
    if (product.listingMode === "ENQUIRY_ONLY") {
      setNoticeTone("danger");
      setNotice("This listing is enquiry-only. Contact the seller instead of adding it to cart.");
      return;
    }
    if (!selectedVariant) {
      setNoticeTone("danger");
      setNotice("Select an active product variant.");
      return;
    }

    addMutation.mutate(selectedVariant.id);
  }

  async function handleWishlistToggle() {
    if (!product) {
      setNoticeTone("danger");
      setNotice("Product is still loading.");
      return;
    }

    try {
      const action = await wishlist.toggleWishlist(product.id);
      setNoticeTone("success");
      setNotice(action === "add" ? "Product saved to wishlist." : "Product removed from wishlist.");
    } catch (error) {
      setNoticeTone("danger");
      setNotice(error instanceof Error ? error.message : "Unable to update wishlist.");
    }
  }

  async function handleShare() {
    if (!product) {
      setNoticeTone("danger");
      setNotice("Product is still loading.");
      return;
    }

    const shareUrl = `${window.location.origin}/products/${product.slug}`;
    const shareText = productShareText(product, selectedVariant);
    const clipboardText = `${product.name}\n${shareText}\n${shareUrl}`;
    try {
      if (navigator.share) {
        try {
          await navigator.share({
            title: product.name,
            text: shareText,
            url: shareUrl,
          });
          return;
        } catch (error) {
          if (isShareAbort(error)) {
            return;
          }
          console.error("Product native share failed", error);
        }
      }

      await copyProductShareText(clipboardText);
      setNoticeTone("success");
      setNotice("Product link copied.");
    } catch (error) {
      console.error("Product share fallback failed", error);
      setNoticeTone("danger");
      setNotice("Unable to share this product right now. Please try again.");
    }
  }

  function handleBuyNow() {
    if (!product) {
      setNoticeTone("danger");
      setNotice("Product is still loading.");
      return;
    }
    if (!customerAuth.enabled) {
      setNoticeTone("danger");
      setNotice("Sign in before checkout.");
      return;
    }
    if (!selectedVariant) {
      setNoticeTone("danger");
      setNotice("Select an active product variant.");
      return;
    }
    if (!hasStock) {
      setNoticeTone("danger");
      setNotice("This variant is out of stock.");
      return;
    }

    const directCheckoutUrl = `/checkout?directProductVariantId=${encodeURIComponent(selectedVariant.id)}&directQuantity=${quantity}` as Route;
    try {
      window.sessionStorage.setItem(
        directCheckoutStorageKey,
        JSON.stringify({
          variantId: selectedVariant.id,
          quantity,
          productName: product.name,
          productSlug: product.slug,
          imageUrl,
          sellerName: product.seller.storeName,
          variantName: selectedVariant.variantName ?? null,
          pricePaise: selectedBasePrice,
          currency: selectedVariant.baseCurrency ?? "INR",
        }),
      );
    } catch {
      // Checkout still works from the URL; the snapshot only improves the summary preview.
    }

    router.push(directCheckoutUrl);
  }

  return (
    <StorefrontFrame>
      <ProductToast
        message={notice}
        tone={noticeTone}
        visible={noticeVisible}
        onClose={() => {
          setNoticeVisible(false);
          setNotice(null);
        }}
      />
      {productQuery.isLoading ? (
        <section className="mx-auto grid max-w-[1440px] gap-4 px-4 py-6 md:grid-cols-[minmax(0,1fr)_420px] md:px-6 lg:grid-cols-[minmax(0,1fr)_560px] lg:px-10">
          <StorefrontSkeleton className="min-h-[460px] bg-white" />
          <StorefrontSkeleton className="h-96 bg-white" />
        </section>
      ) : product ? (
        <>
          <section className="mx-auto max-w-[1440px] px-4 pb-3 pt-5 md:px-6 lg:px-10">
            <div className="hidden items-center gap-2 text-sm font-semibold text-[#667085] md:flex">
              <Link href="/" className="inline-flex items-center gap-1.5 transition hover:text-[#ED3500]">
                <Home className="h-4 w-4" aria-hidden="true" /> Home
              </Link>
              <span>/</span>
              <Link href={`/categories/${product.category.slug}` as Route} className="transition hover:text-[#ED3500]">
                {product.category.name}
              </Link>
              <span>/</span>
              <span className="font-black text-[#1F2933]">{product.name}</span>
            </div>
            <Button asChild variant="ghost" size="sm" className="md:hidden">
              <Link href={(product?.category ? `/categories/${product.category.slug}` : "/search") as Route}>
                <ArrowLeft size={16} /> Back to products
              </Link>
            </Button>
          </section>

          <section className="mx-auto grid max-w-[1440px] gap-4 px-4 pb-5 md:grid-cols-[minmax(0,1fr)_minmax(380px,520px)] md:px-6 lg:grid-cols-[minmax(0,0.94fr)_minmax(520px,1.06fr)] lg:px-10">
            <div
              className={cn(
                "grid self-start overflow-hidden rounded-[24px] border border-[#FFE0D6] bg-white p-4 shadow-[0_24px_70px_rgba(22,59,92,0.08)] lg:rounded-[28px]",
                hasGalleryThumbnails && "md:grid-cols-[72px_minmax(0,1fr)] md:gap-4",
              )}
            >
              {hasGalleryThumbnails ? (
                <div className="order-2 mt-4 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:order-1 md:mt-0 md:max-h-[480px] md:flex-col md:overflow-y-auto md:overflow-x-hidden md:pb-0 [&::-webkit-scrollbar]:hidden">
                  {galleryImages.slice(0, 6).map((image) => {
                    const selected = image.id === selectedImage?.id;

                    return (
                      <button
                        key={image.id}
                        type="button"
                        onClick={() => setSelectedImageId(image.id)}
                        className={cn(
                          "relative h-16 w-16 shrink-0 overflow-hidden rounded-[12px] border bg-white shadow-sm transition md:h-[72px] md:w-[72px]",
                          selected ? "border-[#ED3500] ring-2 ring-[#ED3500]/10" : "border-[#E8EDF2] hover:border-[#ED3500]",
                        )}
                        aria-label={`Show ${image.altText ?? product.name}`}
                      >
                        <StorefrontImage
                          src={image.url}
                          alt={image.altText ?? product.name}
                          sizes="72px"
                          allowExternalRemote
                          className="object-contain p-1.5"
                        />
                      </button>
                    );
                  })}
                </div>
              ) : null}

              <div className="relative order-1 h-[min(112vw,520px)] min-h-[340px] overflow-hidden rounded-[22px] bg-[radial-gradient(circle_at_50%_48%,rgba(237,53,0,0.10),transparent_32%),linear-gradient(135deg,#fff_0%,#FFF4EF_100%)] md:order-2 md:h-[520px] md:min-h-0 lg:h-[clamp(430px,calc(100svh-300px),560px)]">
                {discountPercent ? (
                  <span className="absolute right-5 top-5 z-10 rounded-full bg-[#ED3500] px-4 py-2 text-sm font-black text-white shadow-[0_12px_24px_rgba(237,53,0,0.24)]">
                    {activeDeal ? "Deal" : `${discountPercent}% OFF`}
                  </span>
                ) : null}
                <div className="absolute inset-5 z-0 flex items-center justify-center md:inset-7 lg:inset-9">
                  <div className="relative h-full w-full max-w-[540px]">
                    <StorefrontImage
                      src={imageUrl}
                      alt={selectedImage?.altText ?? product.images[0]?.altText ?? product.name}
                      priority
                      sizes="(max-width: 768px) 100vw, 44vw"
                      fallbackLabel={product.category.name}
                      allowExternalRemote
                      className="object-contain"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-[24px] border border-[#FFE0D6] bg-white p-5 shadow-[0_24px_70px_rgba(22,59,92,0.08)] md:p-6 lg:rounded-[28px]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-wrap gap-2">
                  <span className={cn("rounded-full px-3 py-1 text-xs font-black", isEnquiryOnly ? "bg-[#FFF7E6] text-[#B54708]" : stockStatus.tone === "danger" ? "bg-[#FFE8E1] text-[#C4320A]" : "bg-[#EAFBF2] text-[#0F8A5F]")}>
                    {isEnquiryOnly ? "Enquiry required" : stockStatus.label}
                  </span>
                  <span className="rounded-full bg-[#EAF4FF] px-3 py-1 text-xs font-black text-[#175CD3]">{product.category.name}</span>
                  {purchaseModeBadge ? (
                    <span className="rounded-full bg-[#EAFBF2] px-3 py-1 text-xs font-black text-[#0F8A5F]">{purchaseModeBadge}</span>
                  ) : null}
                  {activeDeal ? <span className="rounded-full bg-[#FFF0EC] px-3 py-1 text-xs font-black text-[#ED3500]">Deal</span> : null}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={!product || isWishlistPending}
                    onClick={() => void handleWishlistToggle()}
                    className={cn("h-12 w-12 rounded-full p-0", isWishlisted && "border-[#ED3500] bg-[#FFF0EC] text-[#ED3500]")}
                    aria-label={isWishlisted ? "Remove from wishlist" : "Add to wishlist"}
                  >
                    <Heart size={18} className={cn(isWishlisted && "fill-current")} />
                  </Button>
                </div>
              </div>

              <h1 className="mt-5 text-3xl font-black leading-tight tracking-normal text-[#1F2933] md:text-4xl">{product.name}</h1>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm font-semibold text-[#667085]">
                <span>by</span>
                <Link href={`/stores/${product.seller.slug}` as Route} className="font-black uppercase tracking-wide text-[#667085] transition hover:text-[#ED3500]">
                  {product.seller.storeName}
                </Link>
                <BadgeCheck className="h-4 w-4 shrink-0 fill-[#ED3500] text-white" aria-hidden="true" />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-4 text-sm font-semibold text-[#667085]">
                <span className="inline-flex items-center gap-1.5 text-[#ED3500]">
                  <Star className="h-4 w-4 fill-[#ED3500]" aria-hidden="true" />
                  <span className="font-black">
                    {reviewCount ? `${averageRating?.toFixed(1)} (${reviewCount} reviews)` : "No reviews yet"}
                  </span>
                </span>
                <span className="h-4 w-px bg-[#E5E7EB]" aria-hidden="true" />
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-4 w-4 text-[#98A2B3]" aria-hidden="true" />
                  Quality checked
                </span>
              </div>

              <div className="mt-6">
                <p className="text-sm font-bold text-[#667085]">Selected price</p>
                <div className="mt-1 flex flex-wrap items-end gap-3">
                  <span className="text-4xl font-black leading-none tracking-normal text-[#ED3500]">
                    {selectedVariant ? market.format(selectedBasePrice) : "Price pending"}
                  </span>
                  {originalDealPrice ? (
                    <span className="text-xl font-black text-[#98A2B3] line-through">
                      {market.format(originalDealPrice)}
                    </span>
                  ) : selectedBaseMrp && selectedBasePrice && selectedBaseMrp > selectedBasePrice ? (
                    <span className="text-xl font-black text-[#98A2B3] line-through">
                      {market.format(selectedBaseMrp)}
                    </span>
                  ) : null}
                  {discountPercent ? (
                    <span className="mb-1 rounded-full bg-[#FFF0EC] px-3 py-1 text-xs font-black text-[#ED3500]">
                      {activeDeal ? `${discountPercent}% deal` : `${discountPercent}% OFF`}
                    </span>
                  ) : null}
                </div>
                <p className="mt-2 text-sm font-semibold text-[#667085]">Inclusive of all taxes</p>
              </div>

              {product.variants.length ? (
                <div className="mt-6">
                  <p className="text-sm font-black text-[#1F2933]">Variant</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {product.variants.map((variant, index) => {
                      const available = isPurchasableVariant(variant);
                      const variantStockStatus = getStorefrontStockStatus(variant.stockQuantity);
                      const label = variant.status !== "ACTIVE" ? "Unavailable" : variantStockStatus.label;
                      const variantLabel = variant.variantName?.trim() || `Option ${index + 1}`;

                      return (
                        <button
                          key={variant.id}
                          type="button"
                          disabled={!available}
                          onClick={() => setSelectedVariantId(variant.id)}
                          className={cn(
                            "min-w-[92px] rounded-[14px] border px-3 py-2 text-left text-sm font-black transition disabled:cursor-not-allowed disabled:opacity-55",
                            selectedVariant?.id === variant.id
                              ? "border-[#ED3500] bg-white text-[#ED3500] shadow-[0_8px_18px_rgba(237,53,0,0.08)]"
                              : "border-[#D8E2EA] bg-white text-[#1F2933] hover:border-[#ED3500]",
                          )}
                        >
                          <span className="block">{variantLabel}</span>
                          <span className="block text-xs font-semibold text-[#667085]">{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="mt-6 flex flex-wrap items-center gap-3">
                {canAddToCart ? (
                  <>
                    <StorefrontQuantityStepper
                      className="h-11"
                      value={quantity}
                      onDecrease={() => setQuantity((current) => Math.max(1, current - 1))}
                      onIncrease={() => setQuantity((current) => Math.min(selectedVariant?.stockQuantity ?? 99, current + 1))}
                      decreaseDisabled={quantity <= 1}
                      increaseDisabled={!selectedVariant || quantity >= selectedVariant.stockQuantity}
                      disabled={!selectedVariant || !hasStock || addMutation.isPending}
                    />
                    <Button
                      type="button"
                      size="lg"
                      disabled={!selectedVariant || !hasStock || addMutation.isPending}
                      onClick={handleAddToCart}
                      className={cn(
                        "min-w-[190px] rounded-full bg-[#ED3500] shadow-[0_14px_28px_rgba(237,53,0,0.20)]",
                        (!selectedVariant || !hasStock) && "bg-[#FFF0EC] text-[#C4320A] hover:bg-[#FFF0EC] [&_svg]:text-[#C4320A]",
                      )}
                    >
                      <ShoppingCart size={18} /> {!selectedVariant ? "Unavailable" : !hasStock ? "Out of stock" : addMutation.isPending ? "Adding" : "Add to cart"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="lg"
                      disabled={!selectedVariant || !hasStock}
                      onClick={handleBuyNow}
                      className="min-w-[160px] rounded-full border-[#ED3500] text-[#ED3500] hover:bg-[#FFF0EC]"
                    >
                      <Zap size={18} /> Buy now
                    </Button>
                  </>
                ) : (
                  <>
                    <Button asChild size="lg" className="rounded-full bg-[#ED3500]">
                      <Link href={`/b2b/enquiries/new?productId=${encodeURIComponent(product.id)}` as Route}>
                        <FilePlus2 size={18} /> Send enquiry
                      </Link>
                    </Button>
                    <Button asChild variant="outline" size="lg" className="rounded-full">
                      <Link href={`/stores/${product.seller.slug}` as Route}>
                        <Store size={18} /> Contact seller
                      </Link>
                    </Button>
                  </>
                )}
                <Button type="button" variant="outline" size="lg" onClick={() => void handleShare()} className="min-w-[140px] rounded-full">
                  <Share2 size={18} /> Share
                </Button>
              </div>

              {!customerAuth.enabled ? (
                <div className="mt-6">
                  <CustomerAuthNotice />
                </div>
              ) : null}

              <div className="mt-6 grid grid-cols-2 gap-0 border-t border-[#E5E7EB] pt-5">
                <ProductTrustItem icon={<Store className="h-5 w-5" />} label="Sold by" value={product.seller.storeName} />
                <ProductTrustItem icon={<ShieldCheck className="h-5 w-5" />} label="Verified seller" value="Checked by 1HandIndia" />
               </div>
            </div>
          </section>

          <section className="mx-auto max-w-[1440px] px-4 pb-4 md:px-6 lg:px-10">
            <div className="grid gap-3 rounded-[20px] border border-[#E5E7EB] bg-white p-4 shadow-[0_14px_36px_rgba(22,59,92,0.05)] md:grid-cols-3 lg:grid-cols-5">
              {serviceHighlights.map((item) => (
                <div key={item.title} className="flex items-center gap-3">
                  <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] border border-[#E8EDF2] bg-white text-[#163B5C]">
                    {item.icon}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-black text-[#1F2933]">{item.title}</span>
                    <span className="mt-0.5 block truncate text-xs font-semibold text-[#667085]">{item.description}</span>
                  </span>
                </div>
              ))}
            </div>
          </section>

          {(product.description || productDetails.highlights.length || productDetails.sections.length) ? (
            <section className="mx-auto max-w-[1440px] px-4 pb-4 md:px-6 lg:px-10">
              <div className="rounded-[20px] border border-[#E5E7EB] bg-white px-5 py-6 shadow-sm md:px-7">

                {/* Description + Highlights grid */}
                <div className="grid gap-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
                  <ProductDescription description={product.description} />

                  {productDetails.highlights.length ? (
                    <div className="border-t border-[#E5E7EB] pt-5 lg:border-l lg:border-t-0 lg:pl-7 lg:pt-0">
                      <p className="mb-3 flex items-center gap-2 text-sm font-black text-[#1F2933]">
                        <span className="grid h-6 w-6 place-items-center rounded-full bg-[#FFF0EC] text-[#ED3500]">
                          <Info className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                        Key highlights
                      </p>
                      <ol className="grid gap-2">
                        {productDetails.highlights.map((highlight, index) => (
                          <li key={highlight} className="flex gap-3 text-sm font-semibold leading-6 text-[#475467]">
                            <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#FFF0EC] text-[10px] font-black text-[#ED3500]" aria-hidden="true">
                              {index + 1}
                            </span>
                            <span className="break-words">{highlight}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </div>

                {/* Detail sections */}
                {productDetails.sections.length ? (
                  <div className="mt-7 divide-y divide-[#E5E7EB] border-t border-[#E5E7EB]">
                    {productDetails.sections.map((detailSection) => (
                      <section
                        key={detailSection.key}
                        className="grid gap-4 py-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8"
                      >
                        <h2 className="flex items-center gap-2 text-sm font-black text-[#1F2933]">
                          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] border border-[#E8EDF2] bg-[#F8FAFC] text-[#163B5C]">
                            <ProductSectionIcon sectionKey={detailSection.key} />
                          </span>
                          {detailSection.title}
                        </h2>
                        <dl className="overflow-hidden rounded-[14px] border border-[#EEF1F4]">
                          {detailSection.rows.map((row, rowIndex) => (
                            <div
                              key={`${row.scope}-${row.key}`}
                              className={cn(
                                "grid grid-cols-[minmax(120px,0.9fr)_minmax(0,1.1fr)] gap-2 px-4 py-3",
                                rowIndex % 2 === 0 ? "bg-white" : "bg-[#FAFBFC]",
                                rowIndex < detailSection.rows.length - 1 && "border-b border-[#EEF1F4]",
                              )}
                            >
                              <dt className="text-xs font-bold leading-5 text-[#667085] self-center">{row.label}</dt>
                              <dd className="whitespace-pre-line break-words text-sm font-black leading-5 text-[#1F2933] self-center text-right">
                                {row.value}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </section>
                    ))}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          <section className="mx-auto max-w-[1440px] px-4 pb-4 md:px-6 lg:px-10">
            <ProductReviewsSection reviews={reviewsQuery.data} isLoading={reviewsQuery.isLoading} />
          </section>

          <section className="mx-auto max-w-[1440px] px-4 pb-14 md:px-6 lg:px-10">
            <div className="rounded-[20px] border border-[#E5E7EB] bg-white p-5 shadow-sm">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <SectionHeading
                  title="Buying support"
                  description={
                    isEnquiryOnly
                      ? "Send an enquiry and the seller will follow up with availability and next steps."
                      : listingMode === "CART_AND_ENQUIRY"
                        ? "Order online, or request a quote if you need bulk quantity or business pricing support."
                        : "Order online with secure checkout, order updates, and customer support."
                  }
                />
                <div className="grid gap-3 text-sm font-semibold text-[#667085] md:grid-cols-3 lg:flex lg:items-center">
                  <SupportPoint icon={<PackageCheck className="h-5 w-5" />} text="Track your order status from your account." />
                  <SupportPoint icon={<Heart className="h-5 w-5" />} text="Listed by a seller checked by 1HandIndia." />
                  {product && listingMode !== "CART" ? (
                    <Button asChild variant="outline" className="rounded-full border-[#ED3500] text-[#ED3500]">
                      <Link href={`/b2b/enquiries/new?productId=${encodeURIComponent(product.id)}` as Route}>
                        <FilePlus2 size={16} /> {isEnquiryOnly ? "Send enquiry" : "Request quote"}
                      </Link>
                    </Button>
                  ) : (
                    <Button asChild variant="outline" className="rounded-full border-[#ED3500] text-[#ED3500]">
                      <Link href="/contact">
                        Contact Support <ArrowRight size={16} />
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </>
      ) : null}

      {productQuery.isError ? (
        <section className="mx-auto max-w-[1440px] px-4 pb-14 md:px-6 lg:px-10">
          <StorefrontErrorPanel error={productQuery.error} onRetry={() => void productQuery.refetch()} />
        </section>
      ) : null}
    </StorefrontFrame>
  );
}

function ProductReviewsSection({
  reviews,
  isLoading,
}: {
  reviews: PaginatedProductReviews | undefined;
  isLoading: boolean;
}) {
  const summary = reviews?.summary;
  const reviewCount = summary?.reviewCount ?? 0;
  const averageRating = summary?.averageRating ?? null;
  const items = reviews?.items ?? [];

  return (
    <div className="rounded-[20px] border border-[#E5E7EB] bg-white p-5 shadow-sm">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <SectionHeading
          title="Customer reviews"
          description={
            reviewCount
              ? `${averageRating?.toFixed(1)} average from ${reviewCount} customer ${reviewCount === 1 ? "review" : "reviews"}.`
              : "Customer reviews from verified purchases will appear here."
          }
        />
        <div className="flex items-center gap-2 rounded-full border border-[#FFE0D6] bg-[#FFF8F5] px-4 py-2 text-sm font-black text-[#ED3500]">
          <Star className={cn("h-4 w-4", reviewCount && "fill-[#ED3500]")} aria-hidden="true" />
          {reviewCount ? averageRating?.toFixed(1) : "New"}
        </div>
      </div>

      {summary ? (
        <div className="mt-5 grid gap-2 sm:grid-cols-5">
          {[5, 4, 3, 2, 1].map((rating) => {
            const count = summary.distribution[rating as 1 | 2 | 3 | 4 | 5] ?? 0;
            const percent = reviewCount ? Math.round((count / reviewCount) * 100) : 0;
            return (
              <div key={rating} className="rounded-2xl bg-[#F8FAFC] px-3 py-2">
                <div className="flex items-center justify-between text-xs font-black text-[#1F2933]">
                  <span>{rating} star</span>
                  <span>{count}</span>
                </div>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#E5E7EB]">
                  <div className="h-full rounded-full bg-[#ED3500]" style={{ width: `${percent}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      ) : null}

      <div className="mt-5 grid gap-3">
        {isLoading ? (
          <StorefrontSkeleton className="h-28 bg-[#F8FAFC]" />
        ) : items.length ? (
          items.map((review) => (
            <article key={review.id} className="rounded-2xl border border-[#E5E7EB] bg-white p-4">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="flex items-center gap-1 text-[#ED3500]">
                    {Array.from({ length: 5 }).map((_, index) => (
                      <Star
                        key={index}
                        className={cn("h-4 w-4", index < review.rating && "fill-[#ED3500]")}
                        aria-hidden="true"
                      />
                    ))}
                  </div>
                  {review.title ? <p className="mt-2 text-sm font-black text-[#1F2933]">{review.title}</p> : null}
                  {review.comment ? (
                    <p className="mt-1 text-sm font-semibold leading-6 text-[#667085]">{review.comment}</p>
                  ) : null}
                </div>
                <div className="text-left text-xs font-bold text-[#667085] sm:text-right">
                  <p>{review.customer.displayName}</p>
                  {review.isVerifiedPurchase ? (
                    <p className="mt-1 inline-flex items-center gap-1 text-[#0F8A5F]">
                      <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      Verified purchase
                    </p>
                  ) : null}
                </div>
              </div>
            </article>
          ))
        ) : (
          <div className="rounded-2xl bg-[#F8FAFC] px-4 py-6 text-sm font-semibold text-[#667085]">
            No customer reviews yet.
          </div>
        )}
      </div>
    </div>
  );
}

function ProductTrustItem({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2 border-r border-[#E5E7EB] px-3 py-2 last:border-r-0 md:justify-center">
      <span className="shrink-0 text-[#163B5C]">{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs font-semibold leading-none text-[#667085]">{label}</span>
        <span className="mt-1 block truncate text-sm font-black leading-tight text-[#1F2933]">{value}</span>
      </span>
    </div>
  );
}

function ProductToast({
  message,
  tone,
  visible,
  onClose,
}: {
  message: string | null;
  tone: "success" | "danger";
  visible: boolean;
  onClose: () => void;
}) {
  if (!message) {
    return null;
  }

  return (
    <div
      className={cn(
        "fixed right-4 top-[calc(env(safe-area-inset-top)+128px)] z-[150] w-[min(360px,calc(100vw-2rem))] rounded-lg border border-[#D8E2EA] bg-white px-4 py-3 text-sm font-black text-[#163B5C] shadow-[0_18px_44px_rgba(15,23,42,0.18)] transition-all duration-300 ease-out md:right-6 md:top-36",
        visible ? "translate-x-0 opacity-100" : "translate-x-8 opacity-0",
      )}
      role={tone === "danger" ? "alert" : "status"}
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <span className={cn("mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full", tone === "danger" ? "bg-[#FDECEC] text-[#D64545]" : "bg-[#EAFBF2] text-[#0F8A5F]")}>
          {tone === "danger" ? <CircleAlert className="h-4 w-4" aria-hidden="true" /> : <BadgeCheck className="h-4 w-4" aria-hidden="true" />}
        </span>
        <p className="min-w-0 flex-1 leading-5">{message}</p>
        <button
          type="button"
          className="rounded-full px-1 text-[#667085] transition hover:bg-[#F8FAFC] hover:text-[#1F2933]"
          onClick={onClose}
          aria-label="Dismiss notification"
        >
          x
        </button>
      </div>
    </div>
  );
}

function SupportPoint({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span className="flex items-center gap-3">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[12px] border border-[#E8EDF2] bg-white text-[#163B5C]">
        {icon}
      </span>
      <span className="max-w-[220px] leading-5">{text}</span>
    </span>
  );
}

function ProductDescription({ description }: { description: string }) {
  const COLLAPSE_AT = 320;
  const [expanded, setExpanded] = useState(false);
  const isLong = description.length > COLLAPSE_AT;
  const displayText = isLong && !expanded ? `${description.slice(0, COLLAPSE_AT).trimEnd()}…` : description;

  return (
    <div>
      <p className="mb-3 flex items-center gap-2 text-lg font-black text-[#1F2933]">
        About this product
      </p>
      <p className="whitespace-pre-wrap break-words text-sm font-semibold leading-7 text-[#667085]">
        {displayText || "Helpful product information shared by the seller."}
      </p>
      {isLong ? (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-2 text-xs font-black text-[#ED3500] hover:underline focus:outline-none"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      ) : null}
    </div>
  );
}

type ProductSectionKey = "OVERVIEW" | "COMPLIANCE" | "FULFILMENT" | "IDENTIFIERS" | "SPECIFICATIONS" | "VARIANT";

function ProductSectionIcon({ sectionKey }: { sectionKey: ProductSectionKey | string }) {
  switch (sectionKey) {
    case "OVERVIEW":
      return <Info className="h-3.5 w-3.5" aria-hidden="true" />;
    case "COMPLIANCE":
      return <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />;
    case "FULFILMENT":
      return <Truck className="h-3.5 w-3.5" aria-hidden="true" />;
    case "IDENTIFIERS":
      return <Barcode className="h-3.5 w-3.5" aria-hidden="true" />;
    case "SPECIFICATIONS":
      return <Layers className="h-3.5 w-3.5" aria-hidden="true" />;
    case "VARIANT":
      return <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />;
    default:
      return <Tag className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function productServiceHighlights() {
  return [
    {
      title: "Buyer Protection",
      description: "Safe payments and secure shopping",
      icon: <ShieldCheck className="h-5 w-5" aria-hidden="true" />,
    },
    {
      title: "Easy Returns",
      description: "Based on seller's return policy",
      icon: <RefreshCcw className="h-5 w-5" aria-hidden="true" />,
    },
    {
      title: "Genuine Products",
      description: "Approved marketplace products",
      icon: <BadgeCheck className="h-5 w-5" aria-hidden="true" />,
    },
    {
      title: "Secure Payments",
      description: "Multiple payment options",
      icon: <CreditCard className="h-5 w-5" aria-hidden="true" />,
    },
    {
      title: "24/7 Support",
      description: "We're here to help",
      icon: <Headphones className="h-5 w-5" aria-hidden="true" />,
    },
  ];
}

function publicPurchaseModeLabel(value: string) {
  if (value === "ENQUIRY_ONLY") {
    return "Enquiry only";
  }

  if (value === "CART_AND_ENQUIRY") {
    return "Quote available";
  }

  return null;
}

function productShareText(product: ProductSummary, variant: ProductVariant | null) {
  const description = product.description?.trim();
  const priceText = variant ? `Price: ${formatMoney(variant.pricePaise, variant.currency)}.` : "";
  const sellerText = product.seller?.storeName ? `Sold by ${product.seller.storeName}.` : "";

  return [description, priceText, sellerText].filter(Boolean).join(" ");
}

function isShareAbort(error: unknown) {
  return error instanceof DOMException && (error.name === "AbortError" || error.name === "NotAllowedError");
}

async function copyProductShareText(text: string) {
  if (navigator.clipboard?.writeText && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }

  const textArea = document.createElement("textarea");
  textArea.value = text;
  textArea.setAttribute("readonly", "");
  textArea.style.position = "fixed";
  textArea.style.left = "-9999px";
  textArea.style.top = "0";
  document.body.appendChild(textArea);
  textArea.select();
  try {
    const copied = document.execCommand("copy");
    if (!copied) {
      throw new Error("Clipboard copy command returned false.");
    }
  } finally {
    document.body.removeChild(textArea);
  }
}
