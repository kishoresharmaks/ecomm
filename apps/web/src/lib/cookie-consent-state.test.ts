import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  cookieConsentBootstrapScript,
  cookieConsentDismissedKey,
  cookieConsentSessionKey,
  cookieConsentSettledAttribute,
  cookieConsentStorageKey,
} from "./cookie-consent-state";

function fakeStorage(entries: Record<string, string>) {
  return {
    getItem: (key: string) => (key in entries ? entries[key] : null),
  };
}

function runBootstrap({
  local = {},
  session = {},
}: {
  local?: Record<string, string>;
  session?: Record<string, string>;
}) {
  const attributes = new Set<string>();
  runInNewContext(cookieConsentBootstrapScript(), {
    localStorage: fakeStorage(local),
    sessionStorage: fakeStorage(session),
    document: { documentElement: { setAttribute: (name: string) => attributes.add(name) } },
  });
  return attributes.has(cookieConsentSettledAttribute);
}

describe("cookie consent bootstrap script", () => {
  it("keeps the server-rendered banner for visitors without a stored choice", () => {
    expect(runBootstrap({})).toBe(false);
  });

  it("hides the banner before paint once a choice is stored", () => {
    expect(runBootstrap({ local: { [cookieConsentDismissedKey]: "true" } })).toBe(true);
    expect(
      runBootstrap({ local: { [cookieConsentStorageKey]: JSON.stringify({ choice: "essential" }) } }),
    ).toBe(true);
    expect(runBootstrap({ session: { [cookieConsentSessionKey]: "true" } })).toBe(true);
  });

  it("keeps the banner when the stored choice is unreadable, like the banner component", () => {
    expect(runBootstrap({ local: { [cookieConsentStorageKey]: "{not json" } })).toBe(false);
    expect(runBootstrap({ local: { [cookieConsentStorageKey]: "null" } })).toBe(false);
  });

  it("does not throw when storage access is blocked", () => {
    const attributes = new Set<string>();
    expect(() =>
      runInNewContext(cookieConsentBootstrapScript(), {
        get localStorage() {
          throw new Error("blocked");
        },
        document: { documentElement: { setAttribute: (name: string) => attributes.add(name) } },
      }),
    ).not.toThrow();
    expect(attributes.size).toBe(0);
  });
});
