"use client";

import { useState, useRef, MouseEvent } from "react";
import { StorefrontImage } from "../storefront-image";
import { cn } from "@indihub/ui";
import type { ProductImage, ProductSummary } from "@/lib/storefront-api";
import { Sparkles, ZoomIn } from "lucide-react";

type ProductGalleryV2Props = {
  product: ProductSummary;
  selectedImage: ProductImage | null;
  onSelectImage: (image: ProductImage) => void;
  discountPercent?: number | null;
  activeDeal?: { discountBps: number } | null;
};

export function ProductGalleryV2({
  product,
  selectedImage,
  onSelectImage,
  discountPercent,
  activeDeal,
}: ProductGalleryV2Props) {
  const galleryImages = [...product.images].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0),
  );
  const activeImage = selectedImage ?? galleryImages[0] ?? null;

  // Hover zoom lens state
  const [isZooming, setIsZooming] = useState(false);
  const [zoomPos, setZoomPos] = useState({ x: 50, y: 50 });
  const stageRef = useRef<HTMLDivElement>(null);

  function handleMouseMove(e: MouseEvent<HTMLDivElement>) {
    if (!stageRef.current) return;
    const { left, top, width, height } = stageRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((e.clientX - left) / width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - top) / height) * 100));
    setZoomPos({ x, y });
  }

  return (
    <div className="grid gap-4 md:grid-cols-[76px_minmax(0,1fr)] lg:gap-5">
      {/* Left Thumbnail Rail (Vertical on desktop, horizontal on mobile) */}
      {galleryImages.length > 1 ? (
        <div className="order-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none] md:order-1 md:max-h-[540px] md:flex-col md:overflow-y-auto md:overflow-x-hidden md:pb-0 [&::-webkit-scrollbar]:hidden">
          {galleryImages.slice(0, 8).map((img, index) => {
            const isSelected = img.id === activeImage?.id;
            return (
              <button
                key={img.id || index}
                type="button"
                onClick={() => onSelectImage(img)}
                onMouseEnter={() => onSelectImage(img)}
                className={cn(
                  "relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border bg-white p-1 transition-all md:h-[72px] md:w-[72px]",
                  isSelected
                    ? "border-[#ED3500] shadow-[0_0_0_2px_rgba(237,53,0,0.25)]"
                    : "border-[#E5E7EB] hover:border-[#1F2933]",
                )}
                aria-label={`Select product image ${index + 1}`}
              >
                <StorefrontImage
                  src={img.url}
                  alt={img.altText ?? product.name}
                  sizes="72px"
                  allowExternalRemote
                  className="object-contain"
                />
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Main Image Stage */}
      <div
        ref={stageRef}
        onMouseEnter={() => setIsZooming(true)}
        onMouseLeave={() => setIsZooming(false)}
        onMouseMove={handleMouseMove}
        className={cn(
          "relative order-1 flex h-[min(112vw,500px)] items-center justify-center overflow-hidden rounded-xl border border-[#E5E7EB] bg-white p-4 shadow-sm md:order-2 md:h-[520px] lg:h-[560px]",
          galleryImages.length <= 1 && "md:col-span-2",
        )}
      >
        {/* Deal / Discount Overlay Pill */}
        {discountPercent ? (
          <span className="absolute left-4 top-4 z-10 flex items-center gap-1 rounded-full bg-[#ED3500] px-3 py-1 text-xs font-black text-white shadow-md">
            {activeDeal ? (
              <>
                <Sparkles className="h-3 w-3" /> Deal
              </>
            ) : (
              `${discountPercent}% OFF`
            )}
          </span>
        ) : null}

        {/* Hover Zoom Hint */}
        <span className="absolute bottom-3 right-3 z-10 flex items-center gap-1 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-bold text-[#667085] shadow-sm backdrop-blur-sm">
          <ZoomIn className="h-3.5 w-3.5" /> Hover to zoom
        </span>

        {/* Main Rendered Image with Zoom effect */}
        <div
          className="relative h-full w-full transition-transform duration-100 ease-out"
          style={
            isZooming
              ? {
                  transform: "scale(1.85)",
                  transformOrigin: `${zoomPos.x}% ${zoomPos.y}%`,
                }
              : undefined
          }
        >
          <StorefrontImage
            src={activeImage?.url ?? null}
            alt={activeImage?.altText ?? product.name}
            priority
            sizes="(max-width: 768px) 100vw, 42vw"
            fallbackLabel={product.category.name}
            allowExternalRemote
            className="object-contain"
          />
        </div>
      </div>
    </div>
  );
}
