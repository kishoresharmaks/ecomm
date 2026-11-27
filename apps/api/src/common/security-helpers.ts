import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Returns true when the current process is running in a production-like environment.
 */
export function isProductionRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.NODE_ENV === "production" ||
    env.INDIHUB_ENV === "production" ||
    env.INDIHUB_PRODUCTION === "true"
  );
}

/**
 * Allows header-based dev auth overrides only outside production when not disabled.
 */
export function isDevAuthAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  if (isProductionRuntime(env)) {
    return false;
  }

  return env.INDIHUB_ALLOW_DEV_AUTH !== "false";
}

/**
 * Compares two secret strings in constant time via fixed-length SHA-256 digests.
 */
export function safeSecretEquals(
  provided: string | undefined | null,
  expected: string | undefined | null,
): boolean {
  if (!provided || !expected) {
    return false;
  }

  const providedDigest = createHash("sha256").update(provided).digest();
  const expectedDigest = createHash("sha256").update(expected).digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}
