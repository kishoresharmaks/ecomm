import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearResolvedTrackedErrors,
  ingestErrorCandidates,
  loadErrorStore,
  parseRawLogToErrorCandidate,
  updateTrackedErrorStatus,
} from "./errors.js";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "indihub-errors-test-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }
});

describe("Persistent Error Tracker parsing, deduplication & lifecycle", () => {
  it("parses API 5xx JSON logs, ignores expected 4xx warnings, and redacts secrets", () => {
    const warn400 = parseRawLogToErrorCandidate({
      ts: "2026-12-09T06:00:00.000Z",
      stream: "indihub-api-green",
      line: JSON.stringify({
        level: 40,
        msg: "http.request.rejected",
        method: "GET",
        path: "/api/market/currency?countryCode=SG",
        statusCode: 400,
        err: { name: "BadRequestException", message: "Selected market country is not enabled." },
      }),
    });
    expect(warn400).toBeNull();

    const err500 = parseRawLogToErrorCandidate({
      ts: "2026-12-09T06:01:00.000Z",
      stream: "indihub-api-green",
      line: JSON.stringify({
        level: 50,
        msg: "http.request.failed",
        method: "POST",
        path: "/api/checkout?token=Bearer%20supersecret123456",
        statusCode: 500,
        requestId: "req-99",
        err: {
          name: "TypeError",
          message: "Cannot read properties of undefined (Authorization=Bearer secret_tok_987654)",
          stack: "TypeError: oops\n at CheckoutService.create (checkout.ts:10:5)",
        },
      }),
    });
    expect(err500).not.toBeNull();
    expect(err500?.severity).toBe("error");
    expect(err500?.service).toBe("indihub-api");
    expect(err500?.message).not.toContain("secret_tok_987654");
    expect(err500?.rawLine).not.toContain("secret_tok_987654");
    expect(err500?.stackPreview).toContain("CheckoutService.create");
  });

  it("parses Nginx 5xx & [error] lines cleanly", () => {
    const nginx502 = parseRawLogToErrorCandidate({
      ts: "2026-12-09T06:02:00.000Z",
      stream: "nginx",
      line: '10.0.0.1 - - [09/Dec/2026:06:02:00 +0000] "GET /api/products/123 HTTP/1.1" 502 150 "-" "curl/8.0"',
    });
    expect(nginx502?.category).toBe("nginx-5xx");
    expect(nginx502?.severity).toBe("critical");
    expect(nginx502?.statusCode).toBe(502);

    const nginxErr = parseRawLogToErrorCandidate({
      ts: "2026-12-09T06:03:00.000Z",
      stream: "nginx",
      line: '2026/12/09 06:03:00 [error] 123#123: *44 connect() failed (111: Connection refused) while connecting to upstream, request: "GET /api/orders HTTP/1.1"',
    });
    expect(nginxErr?.category).toBe("nginx-error");
    expect(nginxErr?.severity).toBe("critical");
  });

  it("groups Blue/Green slots + dynamic IDs, prevents duplicate event counting, persists to disk, and auto-reopens regressions", async () => {
    const dir = await makeTempDir();

    const firstBlue = parseRawLogToErrorCandidate({
      ts: "2026-12-09T06:00:00.000Z",
      stream: "indihub-api-blue",
      line: JSON.stringify({
        level: 50,
        time: Date.parse("2026-12-09T06:00:00.000Z"),
        method: "GET",
        path: "/api/orders/101",
        statusCode: 500,
        err: { name: "PrismaClientKnownRequestError", message: "Connection timeout for order 101" },
      }),
    })!;

    const secondGreen = parseRawLogToErrorCandidate({
      ts: "2026-12-09T06:05:00.000Z",
      stream: "indihub-api-green",
      line: JSON.stringify({
        level: 50,
        time: Date.parse("2026-12-09T06:05:00.000Z"),
        method: "GET",
        path: "/api/orders/202",
        statusCode: 500,
        err: { name: "PrismaClientKnownRequestError", message: "Connection timeout for order 202" },
      }),
    })!;

    // First ingestion + immediate duplicate poll with the same event
    const snap1 = await ingestErrorCandidates(dir, [firstBlue, secondGreen, firstBlue], {
      sourceMode: "loki",
      ingestError: null,
      ingestedMs: Date.parse("2026-12-09T06:05:10.000Z"),
    });

    expect(snap1.issues).toHaveLength(1);
    expect(snap1.issues[0].occurrenceCount).toBe(2);
    expect(snap1.issues[0].sources).toEqual(["indihub-api-blue", "indihub-api-green"]);

    // Verify persistence across cold reload from errors.json
    const reloaded = await loadErrorStore(dir);
    expect(reloaded.issues).toHaveLength(1);
    expect(reloaded.issues[0].occurrenceCount).toBe(2);

    // Resolve issue
    const resolved = await updateTrackedErrorStatus(dir, {
      id: reloaded.issues[0].id,
      status: "resolved",
      actor: "krishkishoreks@gmail.com",
      note: "Increased connection pool size",
    });
    expect(resolved?.issue.status).toBe("resolved");
    expect(resolved?.snapshot.summary.openCount).toBe(0);

    // Subsequent identical regression after resolvedAt reopens it automatically
    const regression = parseRawLogToErrorCandidate({
      ts: "2099-01-01T00:00:00.000Z",
      stream: "indihub-api-green",
      line: JSON.stringify({
        level: 50,
        time: Date.parse("2099-01-01T00:00:00.000Z"),
        method: "GET",
        path: "/api/orders/303",
        statusCode: 500,
        err: { name: "PrismaClientKnownRequestError", message: "Connection timeout for order 303" },
      }),
    })!;

    const reopenedSnap = await ingestErrorCandidates(dir, [regression], {
      sourceMode: "docker",
      ingestError: "Loki unavailable",
      ingestedMs: Date.parse("2099-01-01T00:01:00.000Z"),
    });
    expect(reopenedSnap.issues[0].status).toBe("open");
    expect(reopenedSnap.issues[0].reopenedCount).toBe(1);
    expect(reopenedSnap.issues[0].occurrenceCount).toBe(3);

    // Re-resolve and clear archived
    await updateTrackedErrorStatus(dir, {
      id: reopenedSnap.issues[0].id,
      status: "resolved",
      actor: "krishkishoreks@gmail.com",
    });
    const cleared = await clearResolvedTrackedErrors(dir);
    expect(cleared.removedCount).toBe(1);
    expect(cleared.snapshot.issues).toHaveLength(0);
  });
});
