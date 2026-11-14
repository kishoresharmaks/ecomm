import type pino from "pino";

type Logger = pino.Logger;

export type GstLifecycleBatchResult = {
  checked: number;
  reverified: number;
  flagged: number;
  failed: number;
  cutoff: string;
};

export function startSellerGstLifecyclePolling(logger: Logger) {
  if (process.env.SELLER_GST_LIFECYCLE_WORKER_ENABLED === "false") {
    logger.info(
      "Seller GST lifecycle worker disabled by SELLER_GST_LIFECYCLE_WORKER_ENABLED=false.",
    );
    return;
  }

  if (!process.env.INTERNAL_API_SECRET) {
    logger.warn(
      "INTERNAL_API_SECRET is not configured in environment. Seller GST lifecycle worker is idle.",
    );
    return;
  }

  const pollIntervalMs = positiveInteger(
    process.env.SELLER_GST_LIFECYCLE_POLL_INTERVAL_MS,
    3_600_000, // 1 hour default
  );
  const batchSize = positiveInteger(
    process.env.SELLER_GST_LIFECYCLE_BATCH_SIZE,
    25,
  );
  let running = false;

  const poll = async () => {
    if (running) {
      return;
    }

    running = true;
    try {
      const result = await processDueSellerGstLifecycle(batchSize);
      if (
        result.checked > 0 ||
        result.reverified > 0 ||
        result.flagged > 0 ||
        result.failed > 0
      ) {
        logger.info(result, "Seller GST lifecycle batch processed");
      }
    } catch (error) {
      if (isConnectionRefusedError(error)) {
        logger.warn(
          { batchSize },
          "Internal API is not reachable yet (ECONNREFUSED). Will retry on next scheduled GST lifecycle poll.",
        );
      } else {
        logger.error({ error }, "Seller GST lifecycle poll failed");
      }
    } finally {
      running = false;
    }
  };

  const initialDelayMs = Math.min(pollIntervalMs, 10_000);
  const initialTimer = setTimeout(() => {
    void poll();
  }, initialDelayMs);
  initialTimer.unref?.();

  const intervalTimer = setInterval(() => {
    void poll();
  }, pollIntervalMs);
  intervalTimer.unref?.();

  logger.info(
    { pollIntervalMs, batchSize, initialDelayMs },
    "Seller GST lifecycle re-verification worker started",
  );
}

export async function processDueSellerGstLifecycle(
  batchSize: number,
  request: typeof fetch = fetch,
): Promise<GstLifecycleBatchResult> {
  const internalSecret = process.env.INTERNAL_API_SECRET;
  if (!internalSecret) {
    throw new Error("INTERNAL_API_SECRET is missing.");
  }

  const apiUrl = normalizeInternalApiBaseUrl(
    process.env.INTERNAL_API_URL ||
      process.env.NEXT_PUBLIC_API_URL ||
      (process.env.API_PORT ? `http://127.0.0.1:${process.env.API_PORT}/api` : "http://localhost:4000/api"),
  );

  const response = await request(`${apiUrl}/internal/sellers/reverify-due-gst`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-internal-secret": internalSecret,
    },
    body: JSON.stringify({ batchSize }),
  });

  if (!response.ok) {
    throw new Error(
      `Seller GST lifecycle API responded with status ${response.status}: ${await response.text()}`,
    );
  }

  return (await response.json()) as GstLifecycleBatchResult;
}

export function normalizeInternalApiBaseUrl(value: string) {
  const trimmed = value.trim().replace(/\/+$/, "");
  return trimmed.endsWith("/api") ? trimmed : `${trimmed}/api`;
}

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function isConnectionRefusedError(error: unknown): boolean {
  if (!error) return false;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "object" && error !== null && "message" in error
        ? String((error as { message?: unknown }).message)
        : String(error);
  if (message.includes("ECONNREFUSED")) return true;
  if (typeof error === "object" && error !== null && "cause" in error) {
    const cause = (error as { cause?: unknown }).cause;
    if (
      cause &&
      typeof cause === "object" &&
      "code" in cause &&
      (cause as { code?: unknown }).code === "ECONNREFUSED"
    ) {
      return true;
    }
    if (String(cause).includes("ECONNREFUSED")) {
      return true;
    }
  }
  return false;
}
