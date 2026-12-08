"use client";

import { ReactNode, Suspense } from "react";
import type { CategorySummary, CmsMenuItem } from "@/lib/storefront-api";
import { StorefrontMaintenanceGate } from "@/components/maintenance/maintenance-mode";
import { StorefrontFooter } from "./storefront-footer";
import { StorefrontHeader } from "./storefront-header";
import { StorefrontMobileTabs } from "./storefront-mobile-tabs";

type StorefrontFrameMenus = {
  header?: CmsMenuItem[];
  footer?: CmsMenuItem[];
  legal?: CmsMenuItem[];
};

export function StorefrontFrame({
  children,
  initialMenus,
  initialCategories,
}: {
  children: ReactNode;
  initialMenus?: StorefrontFrameMenus | undefined;
  initialCategories?: CategorySummary[] | undefined;
}) {
  return (
    <StorefrontMaintenanceGate>
      <div className="flex min-h-screen flex-col bg-[#FFFCFB] text-[#1F2933]">
        <Suspense fallback={<div className="h-[160px] bg-[#FFFCFB]" />}>
          <StorefrontHeader initialMenu={initialMenus?.header} initialCategories={initialCategories} />
        </Suspense>
        <div className="flex flex-1 flex-col pb-28 lg:pb-0">
          <main id="main-content" className="flex-1">
            {children}
          </main>
          <StorefrontFooter initialFooterMenu={initialMenus?.footer} initialLegalMenu={initialMenus?.legal} />
        </div>
        <StorefrontMobileTabs />
      </div>
    </StorefrontMaintenanceGate>
  );
}
