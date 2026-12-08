import { createHash } from "node:crypto";

export interface CacheLoadOptions {
  ttlMs: number;
  staleWhileRevalidateMs?: number;
  bypassCache?: boolean;
  onBackgroundError?: (error: unknown) => void;
}

interface CacheEntry<T> {
  value: T;
  freshUntil: number;
  staleUntil: number;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesPattern(key: string, pattern: string): boolean {
  if (pattern === "*") {
    return true;
  }
  if (!pattern.includes("*")) {
    return key === pattern;
  }
  if (pattern.endsWith("*") && !pattern.slice(0, -1).includes("*")) {
    return key.startsWith(pattern.slice(0, -1));
  }
  const regex = new RegExp(`^${pattern.split("*").map(escapeRegex).join(".*")}$`);
  return regex.test(key);
}

/**
 * Process-local TTL cache with stale-while-revalidate and in-flight promise coalescing.
 * Guards against write-after-invalidation races using a monotonic invalidation counter.
 */
export class LocalResponseCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private invalidationVersion = 0;

  constructor(private readonly maxEntries = 500) {}

  get size(): number {
    return this.entries.size;
  }

  getFresh<T>(key: string, now = Date.now()): T | undefined {
    const entry = this.entries.get(key);
    if (!entry || now > entry.freshUntil) {
      return undefined;
    }
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttlMs: number, staleWhileRevalidateMs = 0, now = Date.now()): void {
    if (ttlMs <= 0 && staleWhileRevalidateMs <= 0) {
      return;
    }

    const freshUntil = now + Math.max(0, ttlMs);
    const staleUntil = freshUntil + Math.max(0, staleWhileRevalidateMs);

    this.entries.delete(key);
    this.entries.set(key, {
      value,
      freshUntil,
      staleUntil,
    });
    this.pruneOverflow(now);
  }

  async getOrLoad<T>(
    key: string,
    options: CacheLoadOptions,
    loader: () => Promise<T>,
  ): Promise<T> {
    const ttlMs = Math.max(0, options.ttlMs);
    const swrMs = Math.max(0, options.staleWhileRevalidateMs ?? 0);
    const now = Date.now();

    if (!options.bypassCache) {
      const entry = this.entries.get(key);
      if (entry) {
        if (now <= entry.freshUntil) {
          return entry.value as T;
        }
        if (now <= entry.staleUntil) {
          void this.refreshInFlight(key, ttlMs, swrMs, loader).catch((error: unknown) => {
            options.onBackgroundError?.(error);
          });
          return entry.value as T;
        }
        this.entries.delete(key);
      }
    }

    return this.refreshInFlight(key, ttlMs, swrMs, loader, !options.bypassCache);
  }

  delete(key: string): void {
    this.invalidationVersion += 1;
    this.entries.delete(key);
    this.inFlight.delete(key);
  }

  deletePattern(pattern: string): void {
    this.invalidationVersion += 1;
    if (pattern === "*") {
      this.entries.clear();
      this.inFlight.clear();
      return;
    }

    for (const key of this.entries.keys()) {
      if (matchesPattern(key, pattern)) {
        this.entries.delete(key);
      }
    }
    for (const key of this.inFlight.keys()) {
      if (matchesPattern(key, pattern)) {
        this.inFlight.delete(key);
      }
    }
  }

  clear(): void {
    this.invalidationVersion += 1;
    this.entries.clear();
    this.inFlight.clear();
  }

  private refreshInFlight<T>(
    key: string,
    ttlMs: number,
    swrMs: number,
    loader: () => Promise<T>,
    coalesce = true,
  ): Promise<T> {
    if (coalesce) {
      const existing = this.inFlight.get(key);
      if (existing) {
        return existing as Promise<T>;
      }
    }

    const startVersion = this.invalidationVersion;
    let rawPromise: Promise<T>;
    try {
      rawPromise = Promise.resolve(loader());
    } catch (error) {
      rawPromise = Promise.reject(error);
    }

    const loadPromise = rawPromise
      .then((value) => {
        if (this.invalidationVersion === startVersion) {
          this.set(key, value, ttlMs, swrMs);
        }
        return value;
      })
      .finally(() => {
        if (this.inFlight.get(key) === loadPromise) {
          this.inFlight.delete(key);
        }
      });

    if (coalesce) {
      this.inFlight.set(key, loadPromise);
    }

    return loadPromise;
  }

  private pruneOverflow(now: number): void {
    if (this.entries.size <= this.maxEntries) {
      return;
    }

    for (const [key, entry] of this.entries.entries()) {
      if (now > entry.staleUntil) {
        this.entries.delete(key);
      }
    }

    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value as string | undefined;
      if (!oldestKey) {
        break;
      }
      this.entries.delete(oldestKey);
    }
  }
}

export interface CacheServiceLike {
  cached?: <T>(
    key: string,
    options: CacheLoadOptions,
    loader: () => Promise<T>,
  ) => Promise<T>;
  delete?: (key: string) => Promise<void>;
  deletePattern?: (pattern: string) => Promise<void>;
}

/**
 * Uses the singleton StorefrontCacheService when full caching is available,
 * falling back to a service-local cache instance in lightweight unit test harnesses.
 */
export function loadCachedResource<T>(
  cache: CacheServiceLike | undefined,
  fallbackCache: LocalResponseCache,
  key: string,
  options: CacheLoadOptions,
  loader: () => Promise<T>,
): Promise<T> {
  if (typeof cache?.cached === "function") {
    return cache.cached(key, options, loader);
  }
  return fallbackCache.getOrLoad(key, options, loader);
}

export async function invalidateCachedPattern(
  cache: CacheServiceLike | undefined,
  fallbackCache: LocalResponseCache,
  pattern: string,
): Promise<void> {
  fallbackCache.deletePattern(pattern);
  if (typeof cache?.deletePattern === "function") {
    await cache.deletePattern(pattern);
  }
}

export function stableCacheKeyHash(value: unknown): string {
  const normalized =
    value && typeof value === "object"
      ? Object.entries(value as Record<string, unknown>)
          .filter(([, item]) => item !== undefined && item !== "")
          .sort(([a], [b]) => a.localeCompare(b))
      : value;
  return createHash("sha256").update(JSON.stringify(normalized)).digest("hex").slice(0, 24);
}
