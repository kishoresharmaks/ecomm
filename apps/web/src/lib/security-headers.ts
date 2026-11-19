export type SecurityHeaderOptions = {
  nonce: string;
  origin: string;
};

const defaultWebOrigin = "https://1handindia.com";
const defaultApiOrigin = "https://api.1handindia.com";
const imageKitUploadOrigin = "https://upload.imagekit.io";

export function buildContentSecurityPolicy({ nonce, origin }: SecurityHeaderOptions) {
  const webOrigin = originFromUrl(process.env.NEXT_PUBLIC_WEB_URL) ?? originFromUrl(origin) ?? defaultWebOrigin;
  const apiOrigin = originFromUrl(process.env.NEXT_PUBLIC_API_URL) ?? defaultApiOrigin;
  const apiWebSocketOrigin = apiOrigin.replace(/^https:/, "wss:").replace(/^http:/, "ws:");
  const clerkFrontendOrigin = originFromUrl(process.env.NEXT_PUBLIC_CLERK_FRONTEND_API);
  const analyticsOrigins = analyticsScriptOrigins();
  const analyticsConnectOrigins = analyticsConnectionOrigins();
  const clerkOrigins = [
    "https://*.clerk.accounts.dev",
    "https://*.clerk.com",
    "https://api.clerk.com",
    "https://cdn.clerk.com",
    clerkFrontendOrigin,
  ];
  const razorpayOrigins = ["https://checkout.razorpay.com", "https://*.razorpay.com"];
  const turnstileOrigins = ["https://challenges.cloudflare.com"];
  const sentryOrigins = [`${webOrigin}/_1hi/relay`];
  const reportDirective = ["report-to", "indihub-csp"];
  const reportUriDirective = ["report-uri", `${webOrigin}/security/csp-report`];
  const shouldUpgradeInsecureRequests =
    webOrigin.startsWith("https://") && apiOrigin.startsWith("https://");

  const directives = [
    ["default-src", "'self'"],
    ["base-uri", "'self'"],
    ["object-src", "'none'"],
    ["script-src", "'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...analyticsOrigins, ...razorpayOrigins, ...clerkOrigins, ...turnstileOrigins],
    ["style-src", "'self'", "'unsafe-inline'", `'nonce-${nonce}'`, "https://fonts.googleapis.com", ...analyticsOrigins, ...clerkOrigins, ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_STYLE_SRC)],
    ["style-src-elem", "'self'", "'unsafe-inline'", "https://fonts.googleapis.com", ...analyticsOrigins, ...clerkOrigins, ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_STYLE_SRC)],
    ["style-src-attr", "'unsafe-inline'"],
    ["img-src", "'self'", "https:", "data:", "blob:", apiOrigin, ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_IMG_SRC)],
    ["font-src", "'self'", "data:", "https://fonts.gstatic.com", ...analyticsOrigins, ...clerkOrigins, ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_FONT_SRC)],
    [
      "connect-src",
      "'self'",
      apiOrigin,
      apiWebSocketOrigin,
      imageKitUploadOrigin,
      ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_AWS_S3_ORIGINS ?? "https://1handindia-private-documents-510537391373-ap-south-1-an.s3.ap-south-1.amazonaws.com"),
      ...analyticsConnectOrigins,
      ...razorpayOrigins,
      ...clerkOrigins,
      ...turnstileOrigins,
      ...sentryOrigins,
      ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_CONNECT_SRC),
    ],
    [
      "frame-src",
      "https://www.googletagmanager.com",
      ...analyticsOrigins,
      ...razorpayOrigins,
      ...clerkOrigins,
      ...turnstileOrigins,
      ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_FRAME_SRC),
    ],
    ["worker-src", "'self'", "blob:"],
    ["manifest-src", "'self'"],
    ["form-action", "'self'", ...razorpayOrigins],
    ["frame-ancestors", "'self'", ...parseCsvOrigins(process.env.NEXT_PUBLIC_CSP_FRAME_ANCESTORS)],
    ...(shouldUpgradeInsecureRequests ? [["upgrade-insecure-requests"]] : []),
    reportDirective,
    reportUriDirective,
  ];

  return directives
    .map(([directive, ...sources]) => [directive, ...uniqueNonEmpty(sources)].join(" "))
    .join("; ");
}

export function buildReportToHeader(origin: string) {
  const endpointOrigin = originFromUrl(process.env.NEXT_PUBLIC_WEB_URL) ?? originFromUrl(origin) ?? defaultWebOrigin;

  return JSON.stringify({
    group: "indihub-csp",
    max_age: 10_886_400,
    endpoints: [{ url: `${endpointOrigin}/security/csp-report` }],
    include_subdomains: true,
  });
}

export function buildReportingEndpointsHeader(origin: string) {
  const endpointOrigin = originFromUrl(process.env.NEXT_PUBLIC_WEB_URL) ?? originFromUrl(origin) ?? defaultWebOrigin;
  return `indihub-csp="${endpointOrigin}/security/csp-report"`;
}

export function analyticsIsConfigured() {
  return Boolean(
    process.env.NEXT_PUBLIC_GTM_ID?.trim() ||
      process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ||
      process.env.NEXT_PUBLIC_GOOGLE_ADS_ID?.trim() ||
      process.env.NEXT_PUBLIC_CLOUDFLARE_BEACON_TOKEN?.trim(),
  );
}

function analyticsScriptOrigins() {
  // GA/GTM IDs can be managed in PostgreSQL, which is unavailable to request-time proxy code.
  const origins = [
    "https://www.googletagmanager.com",
    "https://www.googleadservices.com",
    "https://www.google.com",
    "https://pagead2.googlesyndication.com",
    "https://googleads.g.doubleclick.net",
    "https://t.1handindia.com",
    "https://us.posthog.com",
    "https://us-assets.i.posthog.com",
    "https://eu-assets.i.posthog.com",
    "https://*.posthog.com",
    "https://www.clarity.ms",
    "https://*.clarity.ms",
    "https://c.clarity.ms",
  ];

  const posthogHostOrigin = originFromUrl(process.env.NEXT_PUBLIC_POSTHOG_HOST);
  if (posthogHostOrigin) {
    origins.push(posthogHostOrigin);
  }

  const posthogUiHostOrigin = originFromUrl(process.env.NEXT_PUBLIC_POSTHOG_UI_HOST);
  if (posthogUiHostOrigin) {
    origins.push(posthogUiHostOrigin);
  }

  if (process.env.NEXT_PUBLIC_CLOUDFLARE_BEACON_TOKEN?.trim()) {
    origins.push("https://static.cloudflareinsights.com");
  }

  return origins;
}

function analyticsConnectionOrigins() {
  const origins = [...analyticsScriptOrigins()];
  origins.push(
    "https://www.google-analytics.com",
    "https://analytics.google.com",
    "https://*.google-analytics.com",
    "https://*.analytics.google.com",
    "https://www.google.com",
    "https://google.com",
    "https://*.google.com",
    "https://www.googleadservices.com",
    "https://pagead2.googlesyndication.com",
    "https://googleads.g.doubleclick.net",
    "https://*.g.doubleclick.net",
    "https://ad.doubleclick.net",
    "https://t.1handindia.com",
    "https://us.posthog.com",
    "https://us.i.posthog.com",
    "https://eu.i.posthog.com",
    "https://*.posthog.com",
    "https://us-assets.i.posthog.com",
    "https://eu-assets.i.posthog.com",
    "https://*.clarity.ms",
    "https://c.clarity.ms",
    "https://n.clarity.ms",
    "https://r.clarity.ms",
  );

  return origins;
}

function originFromUrl(value?: string | null) {
  const normalizedValue = value?.trim().replace(/^["']|["']$/g, "");
  if (!normalizedValue) {
    return null;
  }

  try {
    return new URL(normalizedValue).origin;
  } catch {
    return null;
  }
}

function parseCsvOrigins(value?: string | null) {
  return uniqueNonEmpty(
    value
      ?.split(",")
      .map((item) => originFromUrl(item) ?? item.trim().replace(/^["']|["']$/g, "")) ?? [],
  );
}

function uniqueNonEmpty(values: Array<string | null | undefined>) {
  return [
    ...new Set(
      values
        .map((value) => (typeof value === "string" ? value.trim() : value))
        .filter(Boolean) as string[],
    ),
  ];
}
