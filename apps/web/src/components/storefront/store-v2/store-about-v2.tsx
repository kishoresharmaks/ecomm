"use client";

import { CalendarDays, MapPin, ShieldCheck, User } from "lucide-react";
import type { StoreProfile } from "@/lib/storefront-api";
import { sellerLocationLabel } from "../storefront-location-utils";

type StoreAboutV2Props = {
  store: StoreProfile;
};

export function StoreAboutV2({ store }: StoreAboutV2Props) {
  const address = store.addresses?.[0];
  const location = sellerLocationLabel(address);
  const memberSince = formatMonthYear(store.createdAt ?? store.profile?.createdAt);
  const description = store.profile?.description?.trim();
  const ownerDisplayName = store.ownerName?.trim() || "Store Owner";
  const activeServiceAreas = (store.serviceAreas ?? []).filter((a) => a.isActive !== false);

  return (
    <section aria-label="About the store" className="space-y-6">
      <div className="rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col gap-6 sm:flex-row sm:items-start sm:gap-8">
          <div className="min-w-0 flex-1 space-y-4">
            <div>
              <div className="flex items-center gap-2">
                <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#FFF0EC] text-[#ED3500]">
                  <User className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-xs font-bold uppercase tracking-wider text-[#667085]">
                  Store Profile & Ownership
                </span>
              </div>
              <h2 className="mt-2 text-xl font-black text-[#1F2933] sm:text-2xl">
                {ownerDisplayName}
              </h2>
            </div>

            {description ? (
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#667085]">About</h3>
                <p className="text-sm font-medium leading-relaxed text-[#475467] sm:text-base">
                  {description}
                </p>
              </div>
            ) : null}

            {/* Verification & Trust Badges */}
            <div className="rounded-xl border border-[#E5E7EB] bg-[#FAFAFA] p-4">
              <div className="flex items-center gap-3">
                <ShieldCheck className="h-5 w-5 text-[#ED3500]" aria-hidden="true" />
                <div>
                  <p className="text-xs font-bold text-[#1F2933]">Verified 1HandIndia Seller</p>
                  <p className="text-xs text-[#667085]">
                    Identity and seller registration documents verified for compliance with 1HandIndia platform standards.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Details Sidebar / Grid */}
          <div className="w-full shrink-0 space-y-4 rounded-xl border border-[#E5E7EB] bg-[#FFFDFC] p-5 sm:w-80">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#667085]">Store Details</h3>

            <dl className="space-y-3.5 text-xs">
              {/* Location */}
              {location !== "Location not shared" ? (
                <div>
                  <dt className="flex items-center gap-1.5 font-bold text-[#667085]">
                    <MapPin className="h-3.5 w-3.5 text-[#ED3500]" />
                    Location
                  </dt>
                  <dd className="mt-1 font-semibold text-[#1F2933]">{location}</dd>
                </div>
              ) : null}

              {/* Postal Address */}
              {address ? (
                <div>
                  <dt className="font-bold text-[#667085]">Operating Region</dt>
                  <dd className="mt-1 font-semibold text-[#1F2933]">
                    {[address.area, address.city, address.state].filter(Boolean).join(", ")}
                  </dd>
                </div>
              ) : null}

              {/* Member Since */}
              {memberSince ? (
                <div>
                  <dt className="flex items-center gap-1.5 font-bold text-[#667085]">
                    <CalendarDays className="h-3.5 w-3.5 text-[#ED3500]" />
                    Member Since
                  </dt>
                  <dd className="mt-1 font-semibold text-[#1F2933]">{memberSince}</dd>
                </div>
              ) : null}

              {/* Service Areas */}
              {activeServiceAreas.length > 0 ? (
                <div>
                  <dt className="font-bold text-[#667085]">Local Service Coverage</dt>
                  <dd className="mt-1 font-semibold text-[#1F2933]">
                    {activeServiceAreas.length} designated coverage zone{activeServiceAreas.length > 1 ? "s" : ""}
                  </dd>
                </div>
              ) : null}
            </dl>
          </div>
        </div>
      </div>
    </section>
  );
}

function formatMonthYear(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(date);
}
