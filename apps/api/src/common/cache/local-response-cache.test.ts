import { afterEach, describe, expect, it, vi } from "vitest";
import { LocalResponseCache } from "./local-response-cache";

describe("LocalResponseCache", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("coalesces concurrent cache misses for the same key into one loader call", async () => {
    const cache = new LocalResponseCache();
    let releaseLoader: (() => void) | undefined;
    const loader = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          releaseLoader = () => resolve("fresh-value");
        }),
    );

    const p1 = cache.getOrLoad("home:default", { ttlMs: 1000 }, loader);
    const p2 = cache.getOrLoad("home:default", { ttlMs: 1000 }, loader);

    expect(loader).toHaveBeenCalledTimes(1);
    releaseLoader?.();
    await expect(Promise.all([p1, p2])).resolves.toEqual(["fresh-value", "fresh-value"]);
  });

  it("returns stale data immediately within SWR window and refreshes in background", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-08T10:00:00.000Z"));

    const cache = new LocalResponseCache();
    let count = 0;
    const loader = vi.fn(async () => `value-${++count}`);

    await expect(
      cache.getOrLoad("categories:public", { ttlMs: 1000, staleWhileRevalidateMs: 5000 }, loader),
    ).resolves.toBe("value-1");

    vi.advanceTimersByTime(1500);

    await expect(
      cache.getOrLoad("categories:public", { ttlMs: 1000, staleWhileRevalidateMs: 5000 }, loader),
    ).resolves.toBe("value-1");

    await vi.runAllTimersAsync();

    await expect(
      cache.getOrLoad("categories:public", { ttlMs: 1000, staleWhileRevalidateMs: 5000 }, loader),
    ).resolves.toBe("value-2");
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("does not overwrite fresh mutations if an in-flight read started before invalidation", async () => {
    const cache = new LocalResponseCache();
    let resolveSlowRead: ((value: string) => void) | undefined;

    const inFlightRead = cache.getOrLoad(
      "settings:seo",
      { ttlMs: 60_000 },
      () =>
        new Promise<string>((resolve) => {
          resolveSlowRead = resolve;
        }),
    );

    cache.deletePattern("settings:*");
    resolveSlowRead?.("stale-read");
    await expect(inFlightRead).resolves.toBe("stale-read");

    const freshLoader = vi.fn(async () => "new-read");
    await expect(
      cache.getOrLoad("settings:seo", { ttlMs: 60_000 }, freshLoader),
    ).resolves.toBe("new-read");
    expect(freshLoader).toHaveBeenCalledTimes(1);
  });
});
