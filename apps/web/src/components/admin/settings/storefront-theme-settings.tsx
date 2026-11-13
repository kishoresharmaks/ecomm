"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { CheckCircle2, ExternalLink, Layout, Save, Sparkles } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, StatusBadge, cn } from "@indihub/ui";
import { useAdminAuth } from "@/components/admin/admin-auth-context";
import { indihubFetch } from "@/lib/api";

type SettingRecord = {
  key: string;
  value: unknown;
};

const THEME_SETTING_KEY = "storefront.pdp.theme";

export function StorefrontThemeSettings({ settings }: { settings: SettingRecord[] }) {
  const auth = useAdminAuth();
  const queryClient = useQueryClient();
  const [selectedTheme, setSelectedTheme] = useState<"V1" | "V2">("V1");
  const [isDirty, setIsDirty] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const sampleProductQuery = useQuery({
    queryKey: ["admin-sample-product-slug"],
    queryFn: () =>
      indihubFetch<{ items: Array<{ slug: string }> }>("/api/products?limit=1"),
    staleTime: 60_000,
  });
  const sampleSlug = sampleProductQuery.data?.items?.[0]?.slug ?? "";

  useEffect(() => {
    if (isDirty) {
      return;
    }

    const saved = settings.find((s) => s.key === THEME_SETTING_KEY)?.value;
    const normalized = typeof saved === "string" ? saved.trim().toUpperCase() : String(saved ?? "").trim().toUpperCase();
    setSelectedTheme(normalized === "V2" || normalized === '"V2"' ? "V2" : "V1");
  }, [isDirty, settings]);

  const saveMutation = useMutation({
    mutationFn: () =>
      indihubFetch(
        `/api/admin/settings/${encodeURIComponent(THEME_SETTING_KEY)}`,
        {
          method: "PUT",
          body: JSON.stringify({
            key: THEME_SETTING_KEY,
            group: "storefront",
            valueType: "STRING",
            value: selectedTheme,
          }),
        },
        auth.authHeaders,
      ),
    onSuccess: async () => {
      setIsDirty(false);
      setNotice(
        selectedTheme === "V2"
          ? "Storefront theme set to V2 (Marketplace Pro). Customer PDP now renders the 3-column Buy Box layout."
          : "Storefront theme set to V1 (Classic). Customer PDP renders the classic card layout.",
      );
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-settings"] }),
        queryClient.invalidateQueries({ queryKey: ["storefront-theme"] }),
      ]);
    },
    onError: (error) =>
      setNotice(error instanceof Error ? error.message : "Unable to save storefront theme setting."),
  });

  return (
    <section className="rounded-lg border border-[#E5E7EB] bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 place-items-center rounded-md bg-[#FFF0EC] text-[#ED3500]">
            <Layout className="h-5 w-5" aria-hidden="true" />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-black text-[#1F2933]">Storefront Product Detail Page (PDP) Theme</h3>
              <StatusBadge tone={isDirty ? "warning" : selectedTheme === "V2" ? "info" : "success"}>
                {isDirty ? "Unsaved changes" : `Active Theme: ${selectedTheme}`}
              </StatusBadge>
            </div>
            <p className="mt-1 text-sm font-semibold leading-6 text-[#667085]">
              Select which architectural layout is served to public customers for product detail pages.
            </p>
          </div>
        </div>
      </div>

      <div className="mt-6 grid gap-4 md:grid-cols-2">
        {/* V1 Classic Option */}
        <div
          onClick={() => {
            setSelectedTheme("V1");
            setIsDirty(true);
            setNotice(null);
          }}
          className={cn(
            "relative cursor-pointer rounded-xl border p-5 transition-all",
            selectedTheme === "V1"
              ? "border-[#ED3500] bg-[#FFFAF8] shadow-[0_4px_16px_rgba(237,53,0,0.08)] ring-2 ring-[#ED3500]/20"
              : "border-[#E5E7EB] bg-white hover:border-[#D8E2EA]",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-base font-black text-[#1F2933]">
              V1 – Classic Two-Column
            </span>
            {selectedTheme === "V1" ? (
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
            setSelectedTheme("V2");
            setIsDirty(true);
            setNotice(null);
          }}
          className={cn(
            "relative cursor-pointer rounded-xl border p-5 transition-all",
            selectedTheme === "V2"
              ? "border-[#ED3500] bg-[#FFFAF8] shadow-[0_4px_16px_rgba(237,53,0,0.08)] ring-2 ring-[#ED3500]/20"
              : "border-[#E5E7EB] bg-white hover:border-[#D8E2EA]",
          )}
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-base font-black text-[#1F2933]">
              <Sparkles className="h-4 w-4 text-[#ED3500]" />
              V2 – Marketplace Pro (Amazon-Inspired)
            </span>
            {selectedTheme === "V2" ? (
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
            <p className="text-sm font-black text-[#1F2933]">Secure Admin Theme Preview</p>
            <p className="mt-1 text-xs font-semibold leading-5 text-[#667085]">
              Preview V2 safely without modifying the customer storefront. Only authenticated administrators can view preview mode.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link
              href={sampleSlug ? (`/products/${sampleSlug}?theme=v2` as Route) : ("/search?theme=v2" as Route)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Preview V2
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
          onClick={() => saveMutation.mutate()}
          disabled={!auth.isAuthenticated || saveMutation.isPending || !isDirty}
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saveMutation.isPending ? "Saving" : "Save theme selection"}
        </Button>
      </div>

      {notice ? (
        <p
          className={`mt-4 rounded-md border p-3 text-sm font-semibold ${
            saveMutation.isError
              ? "border-[#F5B7B7] bg-[#FDECEC] text-[#8A1F1F]"
              : "border-[#BFEAD9] bg-[#E9F7F1] text-[#064C35]"
          }`}
        >
          {notice}
        </p>
      ) : null}
    </section>
  );
}
