type StorefrontRouteLoadingVariant = "grid" | "detail" | "store";

function SkeletonProductGrid() {
  return (
    <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
      {Array.from({ length: 8 }).map((_, index) => (
        <div key={index} className="h-72 animate-pulse rounded-2xl border border-[#F2E9E4] bg-white p-3">
          <div className="h-44 w-full rounded-xl bg-[#F6EFEA]" />
          <div className="mt-3 h-4 w-3/4 rounded bg-[#F3EAE5]" />
          <div className="mt-2 h-4 w-1/2 rounded bg-[#FFE9E1]" />
        </div>
      ))}
    </div>
  );
}

export function StorefrontRouteLoading({ variant = "grid" }: { variant?: StorefrontRouteLoadingVariant }) {
  return (
    <div className="min-h-screen bg-[#FFFCFB] text-[#101828]" aria-busy="true" aria-live="polite">
      <div className="border-b border-[#F2E9E4] bg-white">
        <div className="mx-auto flex h-20 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
          <div className="h-9 w-36 animate-pulse rounded-xl bg-[#F3EAE5]" />
          <div className="hidden h-11 max-w-xl flex-1 animate-pulse rounded-full bg-[#F6EFEA] md:block" />
          <div className="flex items-center gap-3">
            <div className="h-9 w-20 animate-pulse rounded-full bg-[#F3EAE5]" />
            <div className="h-9 w-9 animate-pulse rounded-full bg-[#F3EAE5]" />
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-[1360px] px-4 py-8 sm:px-6 lg:px-10">
        {variant === "detail" ? (
          <div className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr]">
            <div className="aspect-square w-full animate-pulse rounded-3xl bg-[#F6EFEA]" />
            <div className="space-y-4">
              <div className="h-5 w-32 animate-pulse rounded-full bg-[#F6EFEA]" />
              <div className="h-10 w-3/4 animate-pulse rounded-2xl bg-[#F3EAE5]" />
              <div className="h-7 w-40 animate-pulse rounded-xl bg-[#FFE9E1]" />
              <div className="h-28 w-full animate-pulse rounded-2xl bg-[#F6EFEA]" />
              <div className="flex gap-3 pt-2">
                <div className="h-12 flex-1 animate-pulse rounded-full bg-[#ED3500]/20" />
                <div className="h-12 w-32 animate-pulse rounded-full bg-[#F3EAE5]" />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div className={variant === "store" ? "h-52 w-full animate-pulse rounded-3xl bg-[#F6EFEA]" : "h-32 w-full animate-pulse rounded-3xl bg-[#F6EFEA]"} />
            <SkeletonProductGrid />
          </div>
        )}
      </div>
    </div>
  );
}
