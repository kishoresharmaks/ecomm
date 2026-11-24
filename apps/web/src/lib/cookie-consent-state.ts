export const cookieConsentStorageKey = "indihub:privacy:cookie-consent";
export const cookieConsentDismissedKey = "indihub:privacy:cookie-consent-dismissed";
export const cookieConsentSessionKey = "indihub:privacy:cookie-consent-session";
export const cookieConsentSettledAttribute = "data-cookie-consent-settled";

// Runs in <head> before first paint. The banner is server-rendered so new visitors see it
// with the first paint instead of after hydration; this hides it for visitors who already chose.
export function cookieConsentBootstrapScript() {
  return `
    (function () {
      try {
        var settled =
          localStorage.getItem(${JSON.stringify(cookieConsentDismissedKey)}) === "true" ||
          sessionStorage.getItem(${JSON.stringify(cookieConsentSessionKey)}) === "true";
        if (!settled) {
          var raw = localStorage.getItem(${JSON.stringify(cookieConsentStorageKey)});
          if (raw) {
            settled = JSON.parse(raw) !== null;
          }
        }
        if (settled) {
          document.documentElement.setAttribute(${JSON.stringify(cookieConsentSettledAttribute)}, "");
        }
      } catch (error) {}
    })();
  `;
}
