export const apiBaseUrl = process.env.NEXT_PUBLIC_API_URL ?? "https://api.1handindia.com";
export const apiRequestTimeoutMs = Number(process.env.NEXT_PUBLIC_API_TIMEOUT_MS ?? 8000);
const privateApiBasePattern = /^https?:\/\/(127\.0\.0\.1|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3})(:\d+)?(\/|$)/i;

export function serverApiBaseUrl() {
  if (typeof window !== "undefined") {
    return apiBaseUrl;
  }

  const internalUrl = process.env.INTERNAL_API_URL?.trim();
  return internalUrl ? internalUrl.replace(/\/+$/, "") : apiBaseUrl;
}
export const skipDefaultLocalApiOnServer =
  typeof window === "undefined" &&
  process.env.NODE_ENV === "production" &&
  !process.env.NEXT_PUBLIC_API_URL &&
  process.env.INDIHUB_ALLOW_LOCAL_API_BUILD_FETCH !== "true" &&
  privateApiBasePattern.test(apiBaseUrl);

type BearerTokenOptions = {
  skipCache?: boolean;
};

export type IndihubAuthHeaders = {
  platformUserId?: string;
  clerkUserId?: string;
  bearerToken?: string;
  getBearerToken?: (options?: BearerTokenOptions) => Promise<string | null | undefined>;
  onUnauthorized?: (error: IndihubApiError) => void;
};

export const adminCookieSessionMarker = "indihub-admin-cookie-session";

export const userSessionExpiredMessage = "Your sign-in session expired. Please refresh your session or sign in again.";
export const requestTimedOutMessage = "The server is taking longer than expected. Please try again.";
export const networkErrorMessage = "We could not reach 1HandIndia. Please check your connection and try again.";

export class IndihubApiError extends Error {
  readonly status: number;
  readonly details: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "IndihubApiError";
    this.status = status;
    this.details = details;
  }
}

function devIdentityHeaders(auth: IndihubAuthHeaders | undefined, bearerToken: string | null | undefined) {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PUBLIC_INDIHUB_ENABLE_LOCAL_AUTH !== "true"
  ) {
    return {};
  }

  return {
    ...(auth?.platformUserId ? { "x-indihub-user-id": auth.platformUserId } : {}),
    ...(auth?.clerkUserId && !bearerToken ? { "x-clerk-user-id": auth.clerkUserId } : {}),
  };
}

export async function buildAuthHeaders(auth?: IndihubAuthHeaders, options: BearerTokenOptions = {}): Promise<Record<string, string>> {
  const bearerToken = await bearerTokenForRequest(auth, options);
  const authorizationToken = bearerToken === adminCookieSessionMarker ? undefined : bearerToken;

  return {
    ...(authorizationToken ? { Authorization: `Bearer ${authorizationToken}` } : {}),
    ...devIdentityHeaders(auth, bearerToken),
  };
}

export async function indihubFetch<T>(path: string, init?: RequestInit, auth?: IndihubAuthHeaders): Promise<T> {
  let result = await request(path, init, auth, { skipCache: false });
  let response = result.response;

  if (response.status === 401 && auth?.getBearerToken) {
    result = await request(path, init, auth, { skipCache: true });
    response = result.response;
  }

  if (!response.ok) {
    const details = await readErrorDetails(response);
    const error = new IndihubApiError(errorMessage(details, response.status), response.status, details);
    if (response.status === 401) {
      auth?.onUnauthorized?.(error);
    }
    throw error;
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const body = await response.json();
  return decryptResponseBody<T>(body, result.bearerToken);
}

export type IndihubBlobResult = {
  blob: Blob;
  fileName?: string | undefined;
  contentType?: string | undefined;
  response: Response;
};

export async function indihubFetchBlob(
  path: string,
  init?: RequestInit,
  auth?: IndihubAuthHeaders,
): Promise<IndihubBlobResult> {
  const isGetWithoutBody = !init?.body && (!init?.method || init.method.toUpperCase() === "GET");
  const blobInit: RequestInit = {
    ...init,
    headers: {
      ...(isGetWithoutBody ? {} : { "Content-Type": "application/json" }),
      ...init?.headers,
    },
  };

  let result = await request(path, blobInit, auth, { skipCache: false });
  let response = result.response;

  if (response.status === 401 && auth?.getBearerToken) {
    result = await request(path, blobInit, auth, { skipCache: true });
    response = result.response;
  }

  if (!response.ok) {
    const details = await readErrorDetails(response);
    const error = new IndihubApiError(errorMessage(details, response.status), response.status, details);
    if (response.status === 401) {
      auth?.onUnauthorized?.(error);
    }
    throw error;
  }

  const contentDisposition = response.headers.get("content-disposition") ?? "";
  const fileNameMatch = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(contentDisposition);
  const fileName = fileNameMatch?.[1] ? decodeURIComponent(fileNameMatch[1].trim()) : undefined;
  const contentType = response.headers.get("content-type") ?? undefined;
  const blob = await response.blob();

  return { blob, fileName, contentType, response };
}

export async function downloadAuthenticatedBlob(
  path: string,
  fallbackFileName: string,
  auth?: IndihubAuthHeaders,
  init?: RequestInit,
): Promise<{ fileName: string; size: number }> {
  const { blob, fileName } = await indihubFetchBlob(path, init, auth);
  const finalFileName = fileName || fallbackFileName;
  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = finalFileName;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
  return { fileName: finalFileName, size: blob.size };
}

export function userFacingApiErrorMessage(error: unknown) {
  if (error instanceof IndihubApiError) {
    return error.message;
  }

  if (isAbortError(error)) {
    return requestTimedOutMessage;
  }

  if (isNetworkError(error)) {
    return networkErrorMessage;
  }

  if (error instanceof Error) {
    return sanitizeApiMessage(error.message);
  }

  if (typeof error === "string") {
    return sanitizeApiMessage(error);
  }

  return "Something went wrong. Please try again.";
}

async function request(path: string, init: RequestInit | undefined, auth: IndihubAuthHeaders | undefined, options: BearerTokenOptions) {
  if (skipDefaultLocalApiOnServer) {
    throw new Error("Skipping default private API fetch during production server rendering.");
  }

  const bearerToken = await bearerTokenForRequest(auth, options);
  const authorizationToken = bearerToken === adminCookieSessionMarker ? undefined : bearerToken;
  const acceptsEncryptedResponse = authorizationToken && canDecryptEncryptedResponses();
  const method = (init?.method ?? "GET").toUpperCase();
  const isBodylessRead = (method === "GET" || method === "HEAD") && (init?.body === undefined || init?.body === null);
  const hasSpecialBody =
    (typeof FormData !== "undefined" && init?.body instanceof FormData) ||
    (typeof Blob !== "undefined" && init?.body instanceof Blob);
  const headers = new Headers({
    ...(!isBodylessRead && !hasSpecialBody ? { "Content-Type": "application/json" } : {}),
    ...(authorizationToken ? { Authorization: `Bearer ${authorizationToken}` } : {}),
    ...(acceptsEncryptedResponse ? { "x-indihub-accept-encrypted-response": "A256GCM" } : {}),
    ...devIdentityHeaders(auth, bearerToken),
  });

  if (init?.headers) {
    new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  }

  const controller =
    init?.signal || !Number.isFinite(apiRequestTimeoutMs) || apiRequestTimeoutMs <= 0
      ? null
      : new AbortController();
  let timedOut = false;
  const timeoutId = controller
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, apiRequestTimeoutMs)
    : null;

  try {
    const requestInit: RequestInit = {
      ...init,
      headers,
      credentials:
        init?.credentials ??
        (bearerToken === adminCookieSessionMarker ||
        path.startsWith("/api/admin/") ||
        path.startsWith("/api/finance/")
          ? "include"
          : "same-origin"),
      ...(init?.signal || controller?.signal ? { signal: init?.signal ?? controller?.signal ?? null } : {})
    };
    const response = await fetch(`${serverApiBaseUrl()}${path}`, requestInit);

    return { response, bearerToken: authorizationToken };
  } catch (error) {
    if (error instanceof IndihubApiError) {
      throw error;
    }

    if (timedOut || isAbortError(error)) {
      throw new IndihubApiError(requestTimedOutMessage, 408);
    }

    if (isNetworkError(error)) {
      throw new IndihubApiError(networkErrorMessage, 0);
    }

    throw error;
  } finally {
    if (timeoutId) {
      clearTimeout(timeoutId);
    }
  }
}

async function bearerTokenForRequest(auth?: IndihubAuthHeaders, options: BearerTokenOptions = {}) {
  if (!auth?.getBearerToken) {
    return auth?.bearerToken;
  }

  try {
    const token = await auth.getBearerToken({ skipCache: Boolean(options.skipCache) });
    return token ?? auth.bearerToken;
  } catch {
    return auth.bearerToken;
  }
}

async function readErrorDetails(response: Response) {
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    return response.json();
  }

  return response.text();
}

function errorMessage(details: unknown, status: number) {
  let message = "";

  if (typeof details === "string" && details.trim()) {
    message = details;
  }

  if (!message && details && typeof details === "object" && "message" in details) {
    const message = (details as { message?: unknown }).message;
    if (Array.isArray(message)) {
      return sanitizeApiMessage(message.join(", "), status);
    }

    if (typeof message === "string" && message.trim()) {
      return sanitizeApiMessage(message, status);
    }
  }

  return sanitizeApiMessage(message || `Request failed with status ${status}`, status);
}

function sanitizeApiMessage(message: string, status?: number) {
  const trimmed = message.trim();
  if (!trimmed) {
    return status ? `Request failed with status ${status}` : "Something went wrong. Please try again.";
  }

  if (isAbortMessage(trimmed)) {
    return requestTimedOutMessage;
  }

  if (isNetworkErrorMessage(trimmed)) {
    return networkErrorMessage;
  }

  if (isDeveloperAuthMessage(trimmed, status)) {
    return userSessionExpiredMessage;
  }

  // Sanitise developer/technical messages for production users
  if (process.env.NODE_ENV === "production") {
    const lower = trimmed.toLowerCase();

    // Internal database/code syntax errors
    if (lower.includes("prisma") || lower.includes("raw query") || lower.includes("column") || lower.includes("syntax error") || lower.includes("internal server error")) {
      return "We encountered a temporary server error. Please refresh or contact support if this continues.";
    }

    // Shiprocket & Courier integration errors
    if (lower.includes("shiprocket request needs api username") || lower.includes("credentials are not configured") || lower.includes("credentials missing")) {
      return "Courier partner integration is currently being configured by marketplace administrators. Please try again shortly.";
    }
    if (lower.includes("needs seller pickup address") || lower.includes("pickup address is required")) {
      return "Please save a complete business pickup address (line 1, city, state, pincode) before syncing courier pickup locations.";
    }
    if (lower.includes("needs a 10 digit") || lower.includes("phone is required")) {
      return "Please update your store profile with a valid 10-digit mobile phone number before syncing pickup locations.";
    }
    if (lower.includes("shiprocket authentication") || lower.includes("authentication did not return")) {
      return "Unable to authenticate with courier service. Please verify your store address or try again in a few minutes.";
    }
  }

  return trimmed;
}

export function isAbortError(error: unknown): boolean {
  if (!error) {
    return false;
  }

  if (error instanceof IndihubApiError) {
    return error.status === 408 || error.message === requestTimedOutMessage || isAbortMessage(error.message);
  }

  if (error instanceof Error) {
    return error.name === "AbortError" || error.name === "DOMException" || isAbortMessage(error.message);
  }

  if (typeof error === "object") {
    const err = error as { name?: unknown; message?: unknown };
    const name = typeof err.name === "string" ? err.name : "";
    const message = typeof err.message === "string" ? err.message : "";
    return name === "AbortError" || name === "DOMException" || isAbortMessage(message);
  }

  if (typeof error === "string") {
    return isAbortMessage(error);
  }

  return false;
}

export function isAbortMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("fetch is aborted") ||
    lower.includes("signal is aborted") ||
    lower.includes("aborted without reason") ||
    lower.includes("operation was aborted") ||
    lower.includes("the user aborted a request") ||
    lower.includes("request aborted") ||
    lower.includes("fetch aborted") ||
    lower === "abort" ||
    lower.includes("is aborted") ||
    lower.includes("aborted")
  );
}

export function isNetworkError(error: unknown): boolean {
  if (!error) {
    return false;
  }

  if (error instanceof IndihubApiError) {
    return error.message === networkErrorMessage || isNetworkErrorMessage(error.message);
  }

  if (error instanceof Error) {
    return isNetworkErrorMessage(error.message);
  }

  if (typeof error === "object") {
    const err = error as { name?: unknown; message?: unknown };
    const message = typeof err.message === "string" ? err.message : "";
    return isNetworkErrorMessage(message);
  }

  if (typeof error === "string") {
    return isNetworkErrorMessage(error);
  }

  return false;
}

export function isNetworkErrorMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("load failed") ||
    lower.includes("failed to fetch") ||
    lower.includes("networkerror") ||
    lower.includes("network error") ||
    lower.includes("network request failed") ||
    lower.includes("failed to load resource")
  );
}

function isDeveloperAuthMessage(message: string, status?: number) {
  const lower = message.toLowerCase();
  const mentionsToken = lower.includes("session token") || lower.includes("bearer") || lower.includes("jwt") || lower.includes("token is expired") || lower.includes("token expired");
  const mentionsClerkAuth = lower.includes("clerk") && (lower.includes("session") || lower.includes("token") || lower.includes("unauthorized"));

  return mentionsToken || mentionsClerkAuth || (status === 401 && lower.includes("clerk"));
}

type EncryptedResponseEnvelope = {
  encrypted: true;
  alg: "A256GCM";
  iv: string;
  tag: string;
  data: string;
};

async function decryptResponseBody<T>(body: unknown, bearerToken?: string | null) {
  if (!isEncryptedResponseEnvelope(body)) {
    return body as T;
  }

  if (!bearerToken) {
    throw new IndihubApiError("Encrypted response cannot be opened without the active session.", 0);
  }

  if (!canDecryptEncryptedResponses()) {
    throw new IndihubApiError("Encrypted response cannot be opened on this HTTP dev origin. Restart the API and web dev servers, then try again.", 0);
  }

  const context = new TextEncoder().encode(`indihub-response-v1:${bearerToken}`);
  const keyBytes = await globalThis.crypto.subtle.digest("SHA-256", context);
  const key = await globalThis.crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const encrypted = concatBytes(base64ToBytes(body.data), base64ToBytes(body.tag));
  const decrypted = await globalThis.crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: base64ToBytes(body.iv),
    },
    key,
    encrypted,
  );

  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}

function canDecryptEncryptedResponses() {
  const subtle = globalThis.crypto?.subtle;
  return Boolean(
    subtle &&
      typeof subtle.digest === "function" &&
      typeof subtle.importKey === "function" &&
      typeof subtle.decrypt === "function",
  );
}

function isEncryptedResponseEnvelope(value: unknown): value is EncryptedResponseEnvelope {
  return Boolean(
    value &&
      typeof value === "object" &&
      (value as { encrypted?: unknown }).encrypted === true &&
      (value as { alg?: unknown }).alg === "A256GCM" &&
      typeof (value as { iv?: unknown }).iv === "string" &&
      typeof (value as { tag?: unknown }).tag === "string" &&
      typeof (value as { data?: unknown }).data === "string",
  );
}

function base64ToBytes(value: string) {
  const binary = globalThis.atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function concatBytes(first: Uint8Array, second: Uint8Array) {
  const combined = new Uint8Array(first.length + second.length);
  combined.set(first);
  combined.set(second, first.length);
  return combined;
}
