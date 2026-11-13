"use client";

import { useState } from "react";
import type { ProductDetailSection } from "@indihub/shared-types";
import { cn } from "@indihub/ui";

type ProductSpecificationsV2Props = {
  description?: string | null;
  sections: ProductDetailSection[];
};

export function ProductSpecificationsV2({
  description,
  sections,
}: ProductSpecificationsV2Props) {
  const [isDescExpanded, setIsDescExpanded] = useState(false);
  const COLLAPSE_LEN = 360;
  const rawDesc = description?.trim() ?? "";
  const isLongDesc = rawDesc.length > COLLAPSE_LEN;
  const displayDesc = isLongDesc && !isDescExpanded ? `${rawDesc.slice(0, COLLAPSE_LEN).trimEnd()}…` : rawDesc;

  return (
    <div className="space-y-8 rounded-2xl border border-[#E5E7EB] bg-white p-6 md:p-8 shadow-sm">
      {/* Product Description */}
      {rawDesc ? (
        <div className="space-y-3 border-b border-[#E5E7EB] pb-6">
          <h2 className="text-lg font-black text-[#1F2933]">Product Description</h2>
          <p className="whitespace-pre-wrap break-words text-sm font-semibold leading-relaxed text-[#667085]">
            {displayDesc}
          </p>
          {isLongDesc ? (
            <button
              type="button"
              onClick={() => setIsDescExpanded((v) => !v)}
              className="text-xs font-black text-[#ED3500] hover:underline"
            >
              {isDescExpanded ? "Show less" : "Read more"}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Technical Specifications Tables */}
      {sections.length ? (
        <div className="space-y-6">
          <h2 className="text-lg font-black text-[#1F2933]">Technical Details & Specifications</h2>

          <div className="space-y-6">
            {sections.map((section) => (
              <div key={section.key} className="space-y-3">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#667085]">
                  {section.title}
                </h3>
                <div className="overflow-hidden rounded-lg border border-[#E5E7EB]">
                  <table className="w-full text-left text-xs">
                    <tbody>
                      {section.rows.map((row, idx) => (
                        <tr
                          key={`${row.scope}-${row.key}`}
                          className={cn(
                            idx % 2 === 0 ? "bg-[#F8FAFC]" : "bg-white",
                            idx < section.rows.length - 1 && "border-b border-[#EEF1F4]",
                          )}
                        >
                          <th
                            scope="row"
                            className="w-1/3 px-4 py-2.5 font-bold text-[#667085] sm:w-1/4"
                          >
                            {row.label}
                          </th>
                          <td className="px-4 py-2.5 font-black text-[#1F2933]">
                            {row.value}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
