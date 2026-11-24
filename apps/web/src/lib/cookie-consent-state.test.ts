import { readFileSync } from "node:fs";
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
    JSON,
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
        JSON,
      }),
    ).not.toThrow();
    expect(attributes.size).toBe(0);
  });
});

describe("cookie consent banner wiring", () => {
  const layoutSource = readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8");
  const bannerSource = readFileSync(
    new URL("../components/compliance/cookie-consent.tsx", import.meta.url),
    "utf8",
  );
  const cssSource = readFileSync(new URL("../styles/globals.css", import.meta.url), "utf8");

  it("server-renders the banner and hides it with the head attribute instead of mounting late", () => {
    expect(layoutSource).toContain("cookieConsentBootstrapScript()");
    expect(bannerSource).toContain("const [bannerVisible, setBannerVisible] = useState(true);");
    expect(bannerSource).toContain("data-cookie-consent-banner");
    expect(cssSource).toContain(
      `html[${cookieConsentSettledAttribute}] [data-cookie-consent-banner]`,
    );
  });
});
