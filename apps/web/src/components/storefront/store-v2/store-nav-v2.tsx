"use client";

import { useTransition } from "react";
import { Grid, Layers, Sparkles, User, Star } from "lucide-react";
import { cn } from "@indihub/ui";

export type StoreNavTab = "products" | "categories" | "services" | "about" | "reviews";

type StoreNavV2Props = {
  activeTab: StoreNavTab;
  onTabChange: (tab: StoreNavTab) => void;
  productCount?: number;
  categoryCount?: number;
  serviceCount?: number;
  reviewCount?: number;
};

export function StoreNavV2({
  activeTab,
  onTabChange,
  productCount,
  categoryCount,
  serviceCount,
  reviewCount,
}: StoreNavV2Props) {
  const [, startTransition] = useTransition();

  const tabs: Array<{
    id: StoreNavTab;
    label: string;
    icon: typeof Grid;
    count?: number | undefined;
    show: boolean;
  }> = [
    {
      id: "products",
      label: "All Products",
      icon: Grid,
      count: productCount,
      show: true,
    },
    {
      id: "categories",
      label: "Categories",
      icon: Layers,
      count: categoryCount,
      show: (categoryCount ?? 0) > 0,
    },
    {
      id: "services",
      label: "Services",
      icon: Sparkles,
      count: serviceCount,
      show: (serviceCount ?? 0) > 0,
    },
    {
      id: "about",
      label: "About Store",
      icon: User,
      show: true,
    },
    {
      id: "reviews",
      label: "Reviews",
      icon: Star,
      count: reviewCount,
      show: true,
    },
  ];

  function handleSelect(tab: StoreNavTab) {
    startTransition(() => {
      onTabChange(tab);
    });
  }

  return (
    <nav
      className="rounded-2xl border border-[#E5E7EB] bg-white p-1.5 shadow-sm sm:p-2"
      aria-label="Store tabs"
    >
      <div className="flex space-x-1 overflow-x-auto no-scrollbar [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden sm:space-x-2">
        {tabs
          .filter((t) => t.show)
          .map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleSelect(tab.id)}
                className={cn(
                  "group relative inline-flex shrink-0 items-center gap-2 rounded-full px-4 py-2 text-xs font-bold transition sm:text-sm",
                  isActive
                    ? "bg-[#ED3500] text-white shadow-[0_4px_12px_rgba(237,53,0,0.24)]"
                    : "text-[#475467] hover:bg-[#FFF5F2] hover:text-[#ED3500]",
                )}
                aria-current={isActive ? "page" : undefined}
              >
                <Icon
                  className={cn(
                    "h-4 w-4 transition",
                    isActive ? "text-white" : "text-[#667085] group-hover:text-[#ED3500]",
                  )}
                  aria-hidden="true"
                />
                <span>{tab.label}</span>
                {tab.count !== undefined && tab.count > 0 ? (
                  <span
                    className={cn(
                      "ml-0.5 rounded-full px-2 py-0.5 text-[10px] font-black sm:text-xs",
                      isActive
                        ? "bg-white/20 text-white"
                        : "bg-[#F3F4F6] text-[#667085] group-hover:bg-[#FFE5DC] group-hover:text-[#ED3500]",
                    )}
                  >
                    {tab.count.toLocaleString("en-IN")}
                  </span>
                ) : null}
              </button>
            );
          })}
      </div>
    </nav>
  );
}
