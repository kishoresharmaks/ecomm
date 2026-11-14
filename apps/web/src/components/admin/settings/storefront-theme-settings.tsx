"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { CheckCircle2, ExternalLink, Layout, Save, Sparkles, Store } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, StatusBadge, cn } from "@indihub/ui";
import { useAdminAuth } from "@/components/admin/admin-auth-context";
import { indihubFetch } from "@/lib/api";

type SettingRecord = {
  key: string;
  value: unknown;
};

const PDP_THEME_SETTING_KEY = "storefront.pdp.theme";
const STORE_THEME_SETTING_KEY = "storefront.store.theme";

export function StorefrontThemeSettings({ settings }: { settings: SettingRecord[] }) {
  const auth = useAdminAuth();
  const queryClient = useQueryClient();

  // PDP Theme State
  const [selectedPdpTheme, setSelectedPdpTheme] = useState<"V1" | "V2">("V1");
  const [isPdpDirty, setIsPdpDirty] = useState(false);
  const [pdpNotice, setPdpNotice] = useState<string | null>(null);

  // Store Theme State
  const [selectedStoreTheme, setSelectedStoreTheme] = useState<"V1" | "V2">("V1");
  const [isStoreDirty, setIsStoreDirty] = useState(false);
  const [storeNotice, setStoreNotice] = useState<string | null>(null);

  const sampleProductQuery = useQuery({
    queryKey: ["admin-sample-product-slug"],
    queryFn: () =>
      indihubFetch<{ items: Array<{ slug: string }> }>("/api/products?limit=1"),
    staleTime: 60_000,
  });
  const sampleProductSlug = sampleProductQuery.data?.items?.[0]?.slug ?? "";

  const sampleStoreQuery = useQuery({
    queryKey: ["admin-sample-store-slug"],
    queryFn: async () => {
      const data = await indihubFetch<Array<{ slug: string }> | { items: Array<{ slug: string }> }>("/api/sellers?limit=1");
      if (Array.isArray(data)) return data[0]?.slug ?? "";
      return data?.items?.[0]?.slug ?? "";
    },
    staleTime: 60_000,
  });
  const sampleStoreSlug = sampleStoreQuery.data || "bees-hub-farmland-private-limited";

  useEffect(() => {
    if (!isPdpDirty) {
      const saved = settings.find((s) => s.key === PDP_THEME_SETTING_KEY)?.value;
      const normalized = typeof saved === "string" ? saved.trim().toUpperCase() : String(saved ?? "").trim().toUpperCase();
      setSelectedPdpTheme(normalized === "V2" || normalized === '"V2"' ? "V2" : "V1");
    }
  }, [isPdpDirty, settings]);

  useEffect(() => {
    if (!isStoreDirty) {
      const saved = settings.find((s) => s.key === STORE_THEME_SETTING_KEY)?.value;
      const normalized = typeof saved === "string" ? saved.trim().toUpperCase() : String(saved ?? "").trim().toUpperCase();
      setSelectedStoreTheme(normalized === "V2" || normalized === '"V2"' ? "V2" : "V1");
    }
  }, [isStoreDirty, settings]);

  const savePdpMutation = useMutation({
    mutationFn: () =>
      indihubFetch(
        `/api/admin/settings/${encodeURIComponent(PDP_THEME_SETTING_KEY)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            key: PDP_THEME_SETTING_KEY,
            group: "storefront",
            valueType: "STRING",
            value: selectedPdpTheme,
          }),
        },
        auth.authHeaders,
      ),
    onSuccess: async () => {
      setIsPdpDirty(false);
      setPdpNotice(
        selectedPdpTheme === "V2"
          ? "PDP theme set to V2 (Marketplace Pro). Customer PDP now renders the 3-column Buy Box layout."
          : "PDP theme set to V1 (Classic). Customer PDP renders the classic card layout.",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["storefront-theme"] }),
      ]);
    },
    onError: (error) =>
      setPdpNotice(error instanceof Error ? error.message : "Unable to save PDP theme setting."),
  });

  const saveStoreMutation = useMutation({
    mutationFn: () =>
      indihubFetch(
        `/api/admin/settings/${encodeURIComponent(STORE_THEME_SETTING_KEY)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            key: STORE_THEME_SETTING_KEY,
            group: "storefront",
            valueType: "STRING",
            value: selectedStoreTheme,
          }),
        },
        auth.authHeaders,
      ),
    onSuccess: async () => {
      setIsStoreDirty(false);
      setStoreNotice(
        selectedStoreTheme === "V2"
          ? "Store profile theme set to V2 (Modern Storefront). Customer store page now renders the modern storefront."
          : "Store profile theme set to V1 (Classic). Customer store page renders the classic layout.",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["storefront-theme"] }),
      ]);
    },
    onError: (error) =>
      setStoreNotice(error instanceof Error ? error.message : "Unable to save store theme setting."),
  });

  return (
    <div className="space-y-6">
      {/* Store Profile Page (Storefront V2) Theme */}
      <section className="rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-md bg-[#FFF0EC] text-[#ED3500]">
              <Store className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-black text-[#1F2933]">Store Profile Page Theme</h3>
                <StatusBadge tone={isStoreDirty ? "warning" : selectedStoreTheme === "V2" ? "info" : "success"}>
                  {isStoreDirty ? "Unsaved changes" : `Active Theme: ${selectedStoreTheme}`}
                </StatusBadge>
              </div>
              <p className="mt-1 text-sm font-semibold leading-6 text-[#667085]">
                Select which architectural layout is served to public customers for seller storefront profiles (/stores/[slug]).
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {/* V1 Classic Option */}
          <div
            onClick={() => {
              setSelectedStoreTheme("V1");
              setIsStoreDirty(true);
              setStoreNotice(null);
            }}
            className={cn(
              "relative cursor-pointer rounded-xl border p-5 transition-all",
              selectedStoreTheme === "V1"
                ? "border-[#ED3500] bg-[#FFFAF8] shadow-[0_4px_16px_rgba(237,53,0,0.08)] ring-2 ring-[#ED3500]/20"
                : "border-[#E5E7EB] bg-white hover:border-[#D8E2EA]",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-base font-black text-[#1F2933]">
                V1 – Classic Storefront
              </span>
              {selectedStoreTheme === "V1" ? (
                <CheckCircle2 className="h-5 w-5 text-[#ED3500]" />
              ) : (
                <span className="h-5 w-5 rounded-full border border-[#D8E2EA]" />
              )}
            </div>
            <p className="mt-2 text-xs font-semibold leading-5 text-[#667085]">
              Classic vendor profile banner with hero stats, standard product grid, and integrated seller service list.
            </p>
            <ul className="mt-3 space-y-1 text-xs font-semibold text-[#475467]">
              <li className="flex items-center gap-1.5">• Banner with store name heading</li>
              <li className="flex items-center gap-1.5">• Standard product listing</li>
              <li className="flex items-center gap-1.5">• Simple seller details</li>
            </ul>
          </div>

          {/* V2 Modern Storefront Option */}
          <div
            onClick={() => {
              setSelectedStoreTheme("V2");
              setIsStoreDirty(true);
              setStoreNotice(null);
            }}
            className={cn(
              "relative cursor-pointer rounded-xl border p-5 transition-all",
              selectedStoreTheme === "V2"
                ? "border-[#ED3500] bg-[#FFFAF8] shadow-[0_4px_16px_rgba(237,53,0,0.08)] ring-2 ring-[#ED3500]/20"
                : "border-[#E5E7EB] bg-white hover:border-[#D8E2EA]",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-base font-black text-[#1F2933]">
                <Sparkles className="h-4 w-4 text-[#ED3500]" />
                V2 – Modern Storefront (Brand Store)
              </span>
              {selectedStoreTheme === "V2" ? (
                <CheckCircle2 className="h-5 w-5 text-[#ED3500]" />
              ) : (
                <span className="h-5 w-5 rounded-full border border-[#D8E2EA]" />
              )}
            </div>
            <p className="mt-2 text-xs font-semibold leading-5 text-[#667085]">
              Premium ecommerce storefront inspired by Amazon Brand Stores. Highlights logo and owner name, in-store search, category collections, and verified customer reviews.
            </p>
            <ul className="mt-3 space-y-1 text-xs font-semibold text-[#475467]">
              <li className="flex items-center gap-1.5">• Store logo + owner name hero (no bare shop name)</li>
              <li className="flex items-center gap-1.5">• Working tab navigation: Products, Categories, Services, About, Reviews</li>
              <li className="flex items-center gap-1.5">• In-store search, category pills, price & sort controls</li>
            </ul>
          </div>
        </div>

        <div className="mt-5 rounded-md border border-[#D8E2EA] bg-[#F8FAFC] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-black text-[#1F2933]">Secure Admin Store Theme Preview</p>
              <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
                Preview Store V2 safely without modifying the customer storefront. Only authenticated administrators can view preview mode.
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link
                href={`/stores/${sampleStoreSlug}?theme=v2` as Route}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Preview Store V2
              </Link>
            </Button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-[#667085]">
            Default is V1. Customer traffic always renders the active saved theme.
          </p>
          <Button
            type="button"
            onClick={() => saveStoreMutation.mutate()}
            disabled={!auth.isAuthenticated || saveStoreMutation.isPending || !isStoreDirty}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {saveStoreMutation.isPending ? "Saving" : "Save store theme selection"}
          </Button>
        </div>

        {storeNotice ? (
          <p
            className={`mt-4 rounded-md border p-3 text-sm font-semibold ${
              saveStoreMutation.isError
                ? "border-[#F5B7B7] bg-[#FDECEC] text-[#8A1F1F]"
                : "border-[#BFEAD9] bg-[#E9F7F1] text-[#064C35]"
            }`}
          >
            {storeNotice}
          </p>
        ) : null}
      </section>

      {/* Product Detail Page (PDP) Theme */}
      <section className="rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 place-items-center rounded-md bg-[#FFF0EC] text-[#ED3500]">
              <Layout className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg font-black text-[#1F2933]">Product Detail Page (PDP) Theme</h3>
                <StatusBadge tone={isPdpDirty ? "warning" : selectedPdpTheme === "V2" ? "info" : "success"}>
                  {isPdpDirty ? "Unsaved changes" : `Active Theme: ${selectedPdpTheme}`}
                </StatusBadge>
              </div>
              <p className="mt-1 text-sm font-semibold leading-6 text-[#667085]">
                Select which architectural layout is served to public customers for product detail pages (/products/[slug]).
              </p>
            </div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {/* V1 Classic Option */}
          <div
            onClick={() => {
              setSelectedPdpTheme("V1");
              setIsPdpDirty(true);
              setPdpNotice(null);
            }}
            className={cn(
              "relative cursor-pointer rounded-xl border p-5 transition-all",
              selectedPdpTheme === "V1"
                ? "border-[#ED3500] bg-[#FFFAF8] shadow-[0_4px_16px_rgba(237,53,0,0.08)] ring-2 ring-[#ED3500]/20"
                : "border-[#E5E7EB] bg-white hover:border-[#D8E2EA]",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-base font-black text-[#1F2933]">
                V1 – Classic Two-Column
              </span>
              {selectedPdpTheme === "V1" ? (
                <CheckCircle2 className="h-5 w-5 text-[#ED3500]" />
              ) : (
                <span className="h-5 w-5 rounded-full border border-[#D8E2EA]" />
              )}
            </div>
            <p className="mt-2 text-xs font-semibold leading-5 text-[#667085]">
              Dual-column hero card structure with large product imagery, clean price block, and bottom horizontal buyer protection highlights.
            </p>
            <ul className="mt-3 space-y-1 text-xs font-semibold text-[#475467]">
              <li className="flex items-center gap-1.5">• 2-column responsive layout</li>
              <li className="flex items-center gap-1.5">• Floating rounded card design</li>
              <li className="flex items-center gap-1.5">• Integrated quantity & action buttons</li>
            </ul>
          </div>

          {/* V2 Marketplace Pro Option */}
          <div
            onClick={() => {
              setSelectedPdpTheme("V2");
              setIsPdpDirty(true);
              setPdpNotice(null);
            }}
            className={cn(
              "relative cursor-pointer rounded-xl border p-5 transition-all",
              selectedPdpTheme === "V2"
                ? "border-[#ED3500] bg-[#FFFAF8] shadow-[0_4px_16px_rgba(237,53,0,0.08)] ring-2 ring-[#ED3500]/20"
                : "border-[#E5E7EB] bg-white hover:border-[#D8E2EA]",
            )}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-base font-black text-[#1F2933]">
                <Sparkles className="h-4 w-4 text-[#ED3500]" />
                V2 – Marketplace Pro (Amazon-Inspired)
              </span>
              {selectedPdpTheme === "V2" ? (
                <CheckCircle2 className="h-5 w-5 text-[#ED3500]" />
              ) : (
                <span className="h-5 w-5 rounded-full border border-[#D8E2EA]" />
              )}
            </div>
            <p className="mt-2 text-xs font-semibold leading-5 text-[#667085]">
              Industry-standard 3-column architecture featuring an interactive left image rail, center bullet points & ratings jump-links, and a sticky right Buy Box.
            </p>
            <ul className="mt-3 space-y-1 text-xs font-semibold text-[#475467]">
              <li className="flex items-center gap-1.5">• 3-column desktop layout with sticky Buy Box</li>
              <li className="flex items-center gap-1.5">• Vertical thumbnail strip + hover zoom lens</li>
              <li className="flex items-center gap-1.5">• 2-column verified customer reviews breakdown</li>
            </ul>
          </div>
        </div>

        <div className="mt-5 rounded-md border border-[#D8E2EA] bg-[#F8FAFC] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-sm font-black text-[#1F2933]">Secure Admin PDP Theme Preview</p>
              <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
                Preview PDP V2 safely without modifying the customer storefront. Only authenticated administrators can view preview mode.
              </p>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link
                href={sampleProductSlug ? (`/products/${sampleProductSlug}?theme=v2` as Route) : ("/search?theme=v2" as Route)}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Preview PDP V2
              </Link>
            </Button>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs font-semibold text-[#667085]">
            Default is V1. Customer traffic always renders the active saved theme.
          </p>
          <Button
            type="button"
            onClick={() => savePdpMutation.mutate()}
            disabled={!auth.isAuthenticated || savePdpMutation.isPending || !isPdpDirty}
          >
            <Save className="h-4 w-4" aria-hidden="true" />
            {savePdpMutation.isPending ? "Saving" : "Save PDP theme selection"}
          </Button>
        </div>

        {pdpNotice ? (
          <p
            className={`mt-4 rounded-md border p-3 text-sm font-semibold ${
              savePdpMutation.isError
                ? "border-[#F5B7B7] bg-[#FDECEC] text-[#8A1F1F]"
                : "border-[#BFEAD9] bg-[#E9F7F1] text-[#064C35]"
            }`}
          >
            {pdpNotice}
          </p>
        ) : null}
      </section>
    </div>
  );
}
