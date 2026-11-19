import { NextRequest, NextResponse } from "next/server";

export type CspReportItem = {
  blockedUrl: string;
  directive: string;
};

const NOISY_CSP_PREFIXES = [
  "chrome-extension://",
  "moz-extension://",
  "safari-extension://",
  "safari-web-extension://",
  "webkit-masked-url://",
  "about:blank",
];

export function isNoisyCspUrl(url: string): boolean {
  if (!url || url === "eval" || url === "inline") {
    return true;
  }
  if (url.includes("/cdn-cgi/scripts/") || url.includes("cloudflare-static/email-decode")) {
    return true;
  }
  return NOISY_CSP_PREFIXES.some((prefix) => url.startsWith(prefix));
}

export function extractCspViolations(rawBody: string): CspReportItem[] {
  try {
    const data = JSON.parse(rawBody);
    if (Array.isArray(data)) {
      return data
        .map((item) => ({
          blockedUrl: String(item?.body?.blockedURL ?? item?.body?.blocked_url ?? item?.blockedURL ?? "").trim(),
          directive: String(item?.body?.effectiveDirective ?? item?.body?.effective_directive ?? "").trim(),
        }))
        .filter((item) => item.blockedUrl || item.directive);
    }

    if (data?.["csp-report"]) {
      const rep = data["csp-report"];
      return [
        {
          blockedUrl: String(rep["blocked-uri"] ?? "").trim(),
          directive: String(rep["effective-directive"] ?? rep["violated-directive"] ?? "").trim(),
        },
      ];
    }
  } catch {
    // Malformed JSON payload
  }
  return [];
}

export async function POST(request: NextRequest) {
  const contentType = request.headers.get("content-type") ?? "";
  const body = await request.text();

  if (body.trim()) {
    const violations = extractCspViolations(body);
    const hasGenuineViolation = violations.some((v) => !isNoisyCspUrl(v.blockedUrl));

    if (violations.length > 0 && !hasGenuineViolation) {
      // Benign client-side extension or eval violation: log concisely at info level to prevent PM2 log flood
      console.info(
        JSON.stringify({
          event: "csp_client_noise_suppressed",
          violations: violations.map((v) => ({ blockedUrl: v.blockedUrl, directive: v.directive })),
        }),
      );
    } else {
      // Genuine external script or origin violation: log warning with violation details
      console.warn(
        JSON.stringify({
          event: "csp_report_received",
          contentType,
          violations: violations.length > 0 ? violations : undefined,
          body: violations.length === 0 ? body.slice(0, 4_000) : undefined,
        }),
      );
    }
  }

  return new NextResponse(null, { status: 204 });
}

export function GET() {
  return NextResponse.json({ status: "ready" });
}
