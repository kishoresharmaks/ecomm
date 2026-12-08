import { afterEach, describe, expect, it, vi } from "vitest";
import {
  adminCookieSessionMarker,
  apiBaseUrl,
  downloadAuthenticatedBlob,
  IndihubApiError,
  indihubFetch,
  indihubFetchBlob,
  requestTimedOutMessage,
  serverApiBaseUrl,
  userFacingApiErrorMessage,
  userSessionExpiredMessage,
  isAbortError,
  isNetworkError,
  networkErrorMessage,
} from "./api";

describe("indihubFetch", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("refreshes a Clerk bearer token once after an unauthorized response", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: "Clerk session token is expired. Sign out and sign in again." }), {
          status: 401,
          headers: { "content-type": "application/json" }
        })
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" }
        })
      );
    const getBearerToken = vi.fn(async (options?: { skipCache?: boolean }) => (options?.skipCache ? "fresh-token" : "old-token"));

    await expect(indihubFetch<{ ok: boolean }>("/api/session-check", undefined, { clerkUserId: "clerk_1", getBearerToken })).resolves.toEqual({ ok: true });

    expect(getBearerToken).toHaveBeenNthCalledWith(1, { skipCache: false });
    expect(getBearerToken).toHaveBeenNthCalledWith(2, { skipCache: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).get("authorization")).toBe("Bearer old-token");
    expect(new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).get("x-clerk-user-id")).toBeNull();
    expect(new Headers((fetchMock.mock.calls[1]?.[1] as RequestInit).headers).get("authorization")).toBe("Bearer fresh-token");
    expect(new Headers((fetchMock.mock.calls[1]?.[1] as RequestInit).headers).get("x-clerk-user-id")).toBeNull();
  });

  it("omits dev identity headers in production unless local auth is explicitly enabled", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    try {
      await indihubFetch("/api/cart", undefined, {
        platformUserId: "user_1",
        clerkUserId: "clerk_1",
      });

      const headers = new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers);
      expect(headers.get("x-indihub-user-id")).toBeNull();
      expect(headers.get("x-clerk-user-id")).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("keeps raw Clerk token errors out of user-facing API failures", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ message: "Clerk session token is expired. Sign out and sign in again." }), {
        status: 401,
        headers: { "content-type": "application/json" }
      })
    );

    await expect(indihubFetch("/api/session-check")).rejects.toMatchObject({
      message: userSessionExpiredMessage,
      status: 401
    } satisfies Partial<IndihubApiError>);
  });

  it("converts raw fetch abort rejections into IndihubApiError(408) in indihubFetch", async () => {
    const domAbortError = new DOMException("Fetch is aborted", "AbortError");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(domAbortError);

    await expect(indihubFetch("/api/test-timeout")).rejects.toMatchObject({
      message: requestTimedOutMessage,
      status: 408
    } satisfies Partial<IndihubApiError>);
  });

  it("keeps raw abort errors out of user-facing API failures", () => {
    const abortError = new Error("signal is aborted without reason");
    abortError.name = "AbortError";

    const fetchAbortedError = new DOMException("Fetch is aborted", "AbortError");

    expect(isAbortError(fetchAbortedError)).toBe(true);
    expect(isAbortError("Fetch is aborted")).toBe(true);
    expect(isAbortError({ name: "AbortError", message: "Fetch is aborted" })).toBe(true);

    expect(userFacingApiErrorMessage(abortError)).toBe(requestTimedOutMessage);
    expect(userFacingApiErrorMessage(fetchAbortedError)).toBe(requestTimedOutMessage);
    expect(userFacingApiErrorMessage("Fetch is aborted")).toBe(requestTimedOutMessage);
    expect(userFacingApiErrorMessage("signal is aborted without reason")).toBe(requestTimedOutMessage);
  });

  it("converts Safari Load failed network rejections into IndihubApiError in indihubFetch", async () => {
    const safariError = new TypeError("Load failed");
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(safariError);

    await expect(indihubFetch("/api/test-network-error")).rejects.toMatchObject({
      message: networkErrorMessage,
      status: 0
    } satisfies Partial<IndihubApiError>);
  });

  it("identifies network fetch errors across Safari, Chrome, and Firefox", () => {
    expect(isNetworkError(new TypeError("Load failed"))).toBe(true);
    expect(isNetworkError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkError(new TypeError("NetworkError when attempting to fetch resource."))).toBe(true);
    expect(userFacingApiErrorMessage(new TypeError("Load failed"))).toBe(networkErrorMessage);
  });

  it("sanitizes obscure API errors to standard messages in production mode", () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      expect(
        userFacingApiErrorMessage(new Error("Raw query failed. Code: 42703. Message: column sp.contact_name does not exist"))
      ).toBe("We encountered a temporary server error. Please refresh or contact support if this continues.");

      expect(
        userFacingApiErrorMessage(new Error("Shiprocket request needs API username/email and password."))
      ).toBe("Courier partner integration is currently being configured by marketplace administrators. Please try again shortly.");

      expect(
        userFacingApiErrorMessage(new Error("Shiprocket request needs seller pickup address line 1."))
      ).toBe("Please save a complete business pickup address (line 1, city, state, pincode) before syncing courier pickup locations.");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("decrypts encrypted bearer-token responses", async () => {
    const envelope = await encryptedEnvelope("session-token", { synced: true });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify(envelope), {
        status: 200,
        headers: { "content-type": "application/json" }
      })
    );

    await expect(indihubFetch<{ synced: true }>("/api/auth/sync-current-user", undefined, { bearerToken: "session-token" })).resolves.toEqual({
      synced: true
    });
    expect(new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers).get("x-indihub-accept-encrypted-response")).toBe("A256GCM");
  });

  it("uses credentials without exposing an admin bearer token", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    await indihubFetch("/api/admin/auth/me", undefined, { bearerToken: adminCookieSessionMarker });

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.credentials).toBe("include");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
  });

  it("fetches blobs with credentials: include for back-office admin sessions", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(new Blob(["order_id,amount\n1,100"]), {
        status: 200,
        headers: {
          "content-disposition": 'attachment; filename="orders-report.csv"',
          "content-type": "text/csv",
        },
      }),
    );

    const result = await indihubFetchBlob(
      "/api/admin/finance/report-exports/job-123/download",
      undefined,
      { bearerToken: adminCookieSessionMarker },
    );

    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.credentials).toBe("include");
    expect(new Headers(init.headers).get("authorization")).toBeNull();
    expect(result.fileName).toBe("orders-report.csv");
    expect(result.contentType).toBe("text/csv");
    expect(await result.blob.text()).toBe("order_id,amount\n1,100");
  });

  it("downloads authenticated blobs programmatically and triggers file download", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(new Blob(["test-content"]), {
        status: 200,
        headers: {
          "content-disposition": 'attachment; filename="custom-export.csv"',
          "content-type": "text/csv",
        },
      }),
    );
    const click = vi.fn();
    const remove = vi.fn();
    const appendChild = vi.fn();
    const anchor = { href: "", download: "", click, remove };
    vi.stubGlobal("document", {
      createElement: vi.fn().mockReturnValue(anchor),
      body: { appendChild },
    });
    const createObjectURL = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:download-url");
    const revokeObjectURL = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});

    try {
      const result = await downloadAuthenticatedBlob(
        "/api/admin/finance/report-exports/job-456/download",
        "fallback.csv",
        { bearerToken: adminCookieSessionMarker },
      );

      expect(result.fileName).toBe("custom-export.csv");
      expect(anchor.download).toBe("custom-export.csv");
      expect(anchor.href).toBe("blob:download-url");
      expect(appendChild).toHaveBeenCalledWith(anchor);
      expect(click).toHaveBeenCalledOnce();
      expect(remove).toHaveBeenCalledOnce();
      expect(createObjectURL).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:download-url");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses INTERNAL_API_URL on the server when configured and keeps public apiBaseUrl in the browser", () => {
    vi.stubEnv("INTERNAL_API_URL", "http://127.0.0.1:4002/");

    try {
      expect(serverApiBaseUrl()).toBe("http://127.0.0.1:4002");

      vi.stubGlobal("window", {} as Window & typeof globalThis);
      expect(serverApiBaseUrl()).toBe(apiBaseUrl);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });

  it("omits content-type on bodyless GET requests to avoid CORS preflights while keeping JSON content-type on POST", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() =>
        Promise.resolve(
          new Response(JSON.stringify({ ok: true }), {
            status: 200,
            headers: { "content-type": "application/json" }
          })
        )
      );

    await indihubFetch("/api/categories");
    await indihubFetch("/api/cart", {
      method: "POST",
      body: JSON.stringify({ productId: "prod_1" })
    });

    const getHeaders = new Headers((fetchMock.mock.calls[0]?.[1] as RequestInit).headers);
    const postHeaders = new Headers((fetchMock.mock.calls[1]?.[1] as RequestInit).headers);
    expect(getHeaders.has("content-type")).toBe(false);
    expect(postHeaders.get("content-type")).toBe("application/json");
  });
});

async function encryptedEnvelope(bearerToken: string, payload: unknown) {
  const keyBytes = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(`indihub-response-v1:${bearerToken}`));
  const key = await globalThis.crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(
    await globalThis.crypto.subtle.encrypt(
      {
        name: "AES-GCM",
        iv
      },
      key,
      new TextEncoder().encode(JSON.stringify(payload))
    )
  );

  return {
    encrypted: true,
    alg: "A256GCM",
    iv: bytesToBase64(iv),
    tag: bytesToBase64(encrypted.slice(-16)),
    data: bytesToBase64(encrypted.slice(0, -16))
  };
}

function bytesToBase64(bytes: Uint8Array) {
  return globalThis.btoa(String.fromCharCode(...bytes));
}
