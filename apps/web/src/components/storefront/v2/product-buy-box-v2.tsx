"use client";

import Link from "next/link";
import type { Route } from "next";
import {
  FilePlus2,
  Heart,
  Lock,
  RotateCcw,
  ShoppingCart,
  Store,
  Truck,
  Zap,
} from "lucide-react";
import { Button, cn } from "@indihub/ui";
import { useMarket } from "@/components/market/market-context";
import {
  type DeliveryMode,
  type ProductSummary,
  type ProductVariant,
  type ReturnPolicySettings,
} from "@/lib/storefront-api";
import { StorefrontQuantityStepper } from "../storefront-ui";

type ProductBuyBoxV2Props = {
  product: ProductSummary;
  selectedVariant: ProductVariant | null;
  selectedBasePrice: number | null;
  quantity: number;
  onQuantityChange: (qty: number) => void;
  onAddToCart: () => void;
  onBuyNow: () => void;
  isAddingToCart: boolean;
  isWishlisted: boolean;
  isWishlistPending: boolean;
  onToggleWishlist: () => void;
  returnPolicy?: ReturnPolicySettings | null | undefined;
};

export function ProductBuyBoxV2({
  product,
  selectedVariant,
  selectedBasePrice,
  quantity,
  onQuantityChange,
  onAddToCart,
  onBuyNow,
  isAddingToCart,
  isWishlisted,
  isWishlistPending,
  onToggleWishlist,
  returnPolicy,
}: ProductBuyBoxV2Props) {
  const market = useMarket();
  const listingMode = product.listingMode ?? "CART";
  const isEnquiryOnly = listingMode === "ENQUIRY_ONLY";
  const canAddToCart = listingMode !== "ENQUIRY_ONLY";
  const hasStock = Boolean(selectedVariant && selectedVariant.stockQuantity > 0);

  const deliveryModes = product.deliveryModes ?? [];
  const returnDays = returnPolicy?.returnWindowDays ?? 7;

  return (
    <aside className="rounded-2xl border border-[#D8E2EA] bg-white p-5 shadow-sm space-y-4">
      {/* Price Header */}
      <div className="flex items-baseline justify-between border-b border-[#F0F4F8] pb-3">
        <span className="text-xs font-bold text-[#667085]">Buy Box Price</span>
        <span className="text-2xl font-black text-[#ED3500]">
          {selectedVariant ? market.format(selectedBasePrice) : "Price pending"}
        </span>
      </div>

      {/* Verified Delivery & Serviceability Information (Correction 3) */}
      <div className="space-y-2.5 text-xs text-[#475467] border-b border-[#F0F4F8] pb-3">
        <div className="flex items-start gap-2">
          <Truck className="h-4 w-4 shrink-0 text-[#163B5C] mt-0.5" />
          <div>
            <span className="font-bold text-[#1F2933]">Fulfillment Modes: </span>
            <span>
              {deliveryModes.length
                ? deliveryModes.map(formatDeliveryMode).join(", ")
                : "Standard Courier Delivery"}
            </span>
          </div>
        </div>

        <div className="flex items-start gap-2">
          <RotateCcw className="h-4 w-4 shrink-0 text-[#163B5C] mt-0.5" />
          <div>
            <span className="font-bold text-[#1F2933]">Returns: </span>
            <span>{returnDays} days returnable / replaceable</span>
          </div>
        </div>

        <p className="text-[11px] font-semibold text-[#667085] bg-[#F8FAFC] p-2 rounded-md border border-[#EEF1F4]">
          ℹ Shipping charges and estimated delivery dates are calculated at checkout based on destination PIN code.
        </p>
      </div>

      {/* Stock Status Indicator */}
      <div>
        <p
          className={cn(
            "text-sm font-black",
            !selectedVariant || !hasStock
              ? "text-[#C4320A]"
              : (selectedVariant.stockQuantity ?? 99) <= 5
                ? "text-[#C4320A]"
                : "text-[#0F8A5F]",
          )}
        >
          {isEnquiryOnly
            ? "Enquiry Required"
            : !selectedVariant || !hasStock
              ? "Currently Unavailable"
              : (selectedVariant.stockQuantity ?? 99) <= 5
                ? `Only ${selectedVariant.stockQuantity} left in stock - order soon`
                : "In Stock"}
        </p>
      </div>

      {/* Quantity & CTAs */}
      {canAddToCart ? (
        <div className="space-y-3">
          {hasStock ? (
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[#667085]">Quantity:</span>
              <StorefrontQuantityStepper
                className="h-9"
                value={quantity}
                onDecrease={() => onQuantityChange(Math.max(1, quantity - 1))}
                onIncrease={() =>
                  onQuantityChange(
                    Math.min(selectedVariant?.stockQuantity ?? 99, quantity + 1),
                  )
                }
                decreaseDisabled={quantity <= 1}
                increaseDisabled={!selectedVariant || quantity >= selectedVariant.stockQuantity}
                disabled={!selectedVariant || !hasStock || isAddingToCart}
              />
            </div>
          ) : null}

          {/* Primary CTA: Add to Cart */}
          <Button
            type="button"
            size="lg"
            disabled={!selectedVariant || !hasStock || isAddingToCart}
            onClick={onAddToCart}
            className={cn(
              "w-full rounded-full bg-[#ED3500] text-white shadow-[0_10px_20px_rgba(237,53,0,0.18)] hover:bg-[#C72D00]",
              (!selectedVariant || !hasStock) &&
                "bg-[#FFF0EC] text-[#C4320A] hover:bg-[#FFF0EC] opacity-80",
            )}
          >
            <ShoppingCart size={18} />
            {!selectedVariant
              ? "Unavailable"
              : !hasStock
                ? "Out of stock"
                : isAddingToCart
                  ? "Adding..."
                  : "Add to Cart"}
          </Button>

          {/* Secondary CTA: Buy Now */}
          <Button
            type="button"
            variant="outline"
            size="lg"
            disabled={!selectedVariant || !hasStock}
            onClick={onBuyNow}
            className="w-full rounded-full border-[#ED3500] text-[#ED3500] hover:bg-[#FFF0EC]"
          >
            <Zap size={18} />
            Buy Now
          </Button>

          {/* Hybrid B2B Quote Trigger */}
          {listingMode === "CART_AND_ENQUIRY" ? (
            <Button
              asChild
              variant="ghost"
              size="sm"
              className="w-full text-xs font-bold text-[#163B5C] hover:text-[#ED3500]"
            >
              <Link href={`/b2b/enquiries/new?productId=${encodeURIComponent(product.id)}` as Route}>
                <FilePlus2 className="h-3.5 w-3.5 mr-1" /> Buying in bulk? Request a Quote
              </Link>
            </Button>
          ) : null}
        </div>
      ) : (
        /* Enquiry Only / B2B Mode */
        <div className="space-y-3">
          <Button asChild size="lg" className="w-full rounded-full bg-[#ED3500] text-white">
            <Link href={`/b2b/enquiries/new?productId=${encodeURIComponent(product.id)}` as Route}>
              <FilePlus2 size={18} /> Send Business Enquiry
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="w-full rounded-full">
            <Link href={`/stores/${product.seller.slug}` as Route}>
              <Store size={18} /> Contact Seller
            </Link>
          </Button>
        </div>
      )}

      {/* Trust & Merchant Information Table */}
      <div className="border-t border-[#F0F4F8] pt-3 text-xs space-y-1.5 text-[#667085]">
        <div className="flex items-center justify-between">
          <span>Payment:</span>
          <span className="font-bold text-[#1F2933] flex items-center gap-1">
            <Lock className="h-3 w-3 text-[#0F8A5F]" /> Secure transaction
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span>Ships from:</span>
          <span className="font-bold text-[#1F2933]">1HandIndia Logistics</span>
        </div>
        <div className="flex items-center justify-between">
          <span>Sold by:</span>
          <Link
            href={`/stores/${product.seller.slug}` as Route}
            className="font-bold text-[#163B5C] hover:text-[#ED3500] hover:underline"
          >
            {product.seller.storeName}
          </Link>
        </div>
      </div>

      {/* Wishlist Button */}
      <div className="border-t border-[#F0F4F8] pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isWishlistPending}
          onClick={onToggleWishlist}
          className={cn(
            "w-full rounded-full text-xs font-black",
            isWishlisted && "border-[#ED3500] bg-[#FFF0EC] text-[#ED3500]",
          )}
        >
          <Heart size={14} className={cn("mr-1.5", isWishlisted && "fill-current")} />
          {isWishlisted ? "Saved in Wishlist" : "Add to Wish List"}
        </Button>
      </div>
    </aside>
  );
}

function formatDeliveryMode(mode: DeliveryMode): string {
  switch (mode) {
    case "STORE_PICKUP":
      return "Store Pickup";
    case "LOCAL_DELIVERY_PARTNER":
      return "Local Delivery Partner";
    case "THIRD_PARTY_COURIER":
      return "Third-Party Courier";
    case "MANUAL_TRANSPORT":
      return "Manual Transport";
    default:
      return mode;
  }
}
