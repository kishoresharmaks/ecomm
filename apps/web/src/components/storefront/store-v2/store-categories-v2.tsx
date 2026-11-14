"use client";

import { Layers } from "lucide-react";
import { cn } from "@indihub/ui";

export type StoreCategoryItem = {
  id: string;
  name: string;
  slug: string;
  productCount: number;
};

type StoreCategoriesV2Props = {
  categories: StoreCategoryItem[];
  selectedCategoryId: string | null;
  onSelectCategory: (categoryId: string | null) => void;
};

export function StoreCategoriesV2({
  categories,
  selectedCategoryId,
  onSelectCategory,
}: StoreCategoriesV2Props) {
  if (!categories.length) {
    return null;
  }

  const totalProducts = categories.reduce((sum, c) => sum + c.productCount, 0);

  return (
    <section aria-label="Store categories" className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-black text-[#1F2933] sm:text-lg">Shop by Category</h2>
        {selectedCategoryId ? (
          <button
            type="button"
            onClick={() => onSelectCategory(null)}
            className="text-xs font-bold text-[#ED3500] hover:underline"
          >
            Clear category filter
          </button>
        ) : null}
      </div>

      <div className="flex gap-2.5 overflow-x-auto no-scrollbar [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden pb-1">
        {/* All Categories Chip */}
        <button
          type="button"
          onClick={() => onSelectCategory(null)}
          className={cn(
            "group inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm",
            selectedCategoryId === null
              ? "border-[#ED3500] bg-[#FFF0EC] text-[#ED3500] shadow-sm ring-1 ring-[#ED3500]"
              : "border-[#E5E7EB] bg-white text-[#475467] hover:border-[#FFD1C4] hover:bg-[#FFFAF8] hover:text-[#ED3500]",
          )}
        >
          <Layers className="h-4 w-4" aria-hidden="true" />
          <span>All Categories</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10px] font-black",
              selectedCategoryId === null ? "bg-[#ED3500] text-white" : "bg-[#F3F4F6] text-[#667085]",
            )}
          >
            {totalProducts}
          </span>
        </button>

        {/* Dynamic Category Chips */}
        {categories.map((cat) => {
          const isSelected = selectedCategoryId === cat.id;

          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(isSelected ? null : cat.id)}
              className={cn(
                "group inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-bold transition sm:text-sm",
                isSelected
                  ? "border-[#ED3500] bg-[#FFF0EC] text-[#ED3500] shadow-sm ring-1 ring-[#ED3500]"
                  : "border-[#E5E7EB] bg-white text-[#475467] hover:border-[#FFD1C4] hover:bg-[#FFFAF8] hover:text-[#ED3500]",
              )}
            >
              <span>{cat.name}</span>
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[10px] font-black",
                  isSelected ? "bg-[#ED3500] text-white" : "bg-[#F3F4F6] text-[#667085]",
                )}
              >
                {cat.productCount}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
