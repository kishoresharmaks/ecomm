import { NextRequest, NextResponse } from "next/server";
import { clerkMiddleware } from "@clerk/nextjs/server";
import {
  buildContentSecurityPolicy,
  buildReportingEndpointsHeader,
  buildReportToHeader,
} from "./lib/security-headers";

const clerkConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY && process.env.CLERK_SECRET_KEY,
);

function isAllowedPostRequest(request: NextRequest): boolean {
  const pathname = request.nextUrl.pathname;

  // 1. Explicit POST API endpoints
  if (pathname === "/security/csp-report") {
    return true;
  }

  // 2. Clerk auth routes across customer, seller, and B2B portals
  if (
    pathname.startsWith("/sign-in") ||
    pathname.startsWith("/sign-up") ||
    pathname.startsWith("/seller/sign-in") ||
    pathname.startsWith("/seller/sign-up") ||
    pathname.startsWith("/b2b/sign-in") ||
    pathname.startsWith("/b2b/sign-up") ||
    pathname.startsWith("/sso-callback")
  ) {
    return true;
  }

  // 3. React Server Component (RSC) and Next.js router client transitions
  const accept = request.headers.get("accept") || "";
  if (accept.includes("text/x-component")) {
    return true;
  }

  return false;
}

export function securityProxy(request: NextRequest) {
  // Reject malformed POST probes to regular page routes at the edge to prevent
  // Next.js framework from crashing with "TypeError: Failed to parse body as FormData".
  // Allow explicit POST endpoints (like CSP reporting), Clerk auth routes, and RSC transitions.
  if (request.method === "POST" && !isAllowedPostRequest(request)) {
    return new NextResponse(null, { status: 405 });
  }

  // Next.js App Router intercepts requests with a "Next-Action" header for Server Actions.
  // apps/web exposes zero Server Actions (all mutations use REST API client calls).
  // Reject vulnerability scanner probes (e.g. Next-Action: x) and stale action hashes at the edge
  // before Next.js framework internals throw unhandled "Server Reference ID" errors.
  if (request.headers.has("next-action") && !isAllowedPostRequest(request)) {
    return new NextResponse(null, { status: 404 });
  }

  const hostHeader = request.headers.get("host") || "";
  const [hostname = "", port] = hostHeader.split(":");
  const isLocal = hostname === "localhost" || hostname === "192.168.1.2";
  
  if (!isLocal && (hostname.startsWith("www.") || (port && port !== "80" && port !== "443"))) {
    const url = request.nextUrl.clone();
    url.hostname = hostname.replace(/^www\./, "");
    url.port = "";
    url.protocol = "https:";
    return NextResponse.redirect(url, 301);
  }

  const nonce = createNonce();
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("x-indihub-pathname", request.nextUrl.pathname);
  const contentSecurityPolicy =
    process.env.NODE_ENV !== "development"
      ? buildContentSecurityPolicy({ nonce, origin: request.nextUrl.origin })
      : null;

  if (contentSecurityPolicy) {
    requestHeaders.set("Content-Security-Policy", contentSecurityPolicy);
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  if (contentSecurityPolicy) {
    const origin = request.nextUrl.origin;
    response.headers.set("Content-Security-Policy", contentSecurityPolicy);
    response.headers.set("Report-To", buildReportToHeader(origin));
    response.headers.set("Reporting-Endpoints", buildReportingEndpointsHeader(origin));
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains; preload");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "SAMEORIGIN");
    response.headers.set("X-XSS-Protection", "0");
    response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    response.headers.set(
      "Permissions-Policy",
      'camera=(), microphone=(), geolocation=(self), payment=(self "https://api.razorpay.com" "https://checkout.razorpay.com")',
    );
  }

  return response;
}

export const proxy = clerkConfigured
  ? clerkMiddleware((_auth, request) => securityProxy(request))
  : securityProxy;

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|llms\\.txt|llms-full\\.txt).*)",
    },
  ],
};

function createNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes));
}
