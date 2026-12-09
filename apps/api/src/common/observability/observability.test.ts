import { BadRequestException, InternalServerErrorException } from "@nestjs/common";
import { lastValueFrom, of, throwError } from "rxjs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiLogger } from "./api-logger";
import { HttpLoggingInterceptor } from "./http-logging.interceptor";
import { normalizeTraceIdentifier, requestContextMiddleware } from "./request-context";
import { redactSensitive, redactText } from "./redaction";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("request context", () => {
  it("accepts bounded trace identifiers and rejects unsafe values", () => {
    expect(normalizeTraceIdentifier("req-123:child")).toBe("req-123:child");
    expect(normalizeTraceIdentifier("bad value with spaces")).toBeUndefined();
    expect(normalizeTraceIdentifier("x".repeat(129))).toBeUndefined();
  });

  it("propagates request and correlation identifiers to response headers", () => {
    const headers = new Map<string, string>();
    const req = { header: (name: string) => ({ "x-request-id": "req-1", "x-correlation-id": "corr-1" })[name] };
    const res = { setHeader: (name: string, value: string) => headers.set(name, value) };
    const next = vi.fn();
    requestContextMiddleware(req as never, res as never, next);
    expect(headers.get("x-request-id")).toBe("req-1");
    expect(headers.get("x-correlation-id")).toBe("corr-1");
    expect(next).toHaveBeenCalledOnce();
  });
});

describe("log redaction", () => {
  it("redacts nested credentials and bearer tokens", () => {
    expect(
      redactSensitive({ authorization: "Bearer abc.def", nested: { password: "secret", safe: "ok" } }),
    ).toEqual({ authorization: "[REDACTED]", nested: { password: "[REDACTED]", safe: "ok" } });
    expect(redactText("Authorization Bearer abc.def token=hello")).toBe(
      "Authorization Bearer [REDACTED] token=[REDACTED]",
    );
  });
});

describe("HttpLoggingInterceptor severity separation", () => {
  const makeContext = (statusCode = 200) =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ method: "GET", path: "/api/market/currency", route: { path: "/api/market/currency" } }),
        getResponse: () => ({ statusCode }),
      }),
    }) as never;

  it("logs expected 4xx HttpException as warn with its resolved HTTP status code", async () => {
    const warnSpy = vi.spyOn(apiLogger, "warn").mockImplementation(() => apiLogger);
    const errSpy = vi.spyOn(apiLogger, "error").mockImplementation(() => apiLogger);
    const interceptor = new HttpLoggingInterceptor();

    await expect(
      lastValueFrom(
        interceptor.intercept(makeContext(200), {
          handle: () => throwError(() => new BadRequestException("Selected market country is not enabled.")),
        }),
      ),
    ).rejects.toThrow("Selected market country is not enabled.");

    expect(errSpy).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 400, route: "/api/market/currency" }),
      "http.request.rejected",
    );
  });

  it("logs 5xx and unhandled non-HTTP errors as error with status >= 500", async () => {
    const warnSpy = vi.spyOn(apiLogger, "warn").mockImplementation(() => apiLogger);
    const errSpy = vi.spyOn(apiLogger, "error").mockImplementation(() => apiLogger);
    const interceptor = new HttpLoggingInterceptor();

    await expect(
      lastValueFrom(
        interceptor.intercept(makeContext(200), {
          handle: () => throwError(() => new InternalServerErrorException("DB failure")),
        }),
      ),
    ).rejects.toThrow("DB failure");

    await expect(
      lastValueFrom(
        interceptor.intercept(makeContext(200), {
          handle: () => throwError(() => new Error("Unexpected crash")),
        }),
      ),
    ).rejects.toThrow("Unexpected crash");

    expect(warnSpy).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledTimes(2);
    expect(errSpy).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ statusCode: 500 }),
      "http.request.failed",
    );
    expect(errSpy).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ statusCode: 500 }),
      "http.request.failed",
    );
  });

  it("logs completed 2xx responses as info", async () => {
    const infoSpy = vi.spyOn(apiLogger, "info").mockImplementation(() => apiLogger);
    const interceptor = new HttpLoggingInterceptor();

    const out = await lastValueFrom(
      interceptor.intercept(makeContext(200), { handle: () => of({ ok: true }) }),
    );
    expect(out).toEqual({ ok: true });
    expect(infoSpy).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 200 }),
      "http.request.completed",
    );
  });
});
