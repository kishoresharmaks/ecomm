export type ApiGroup =
  | "ALL"
  | "CORE_HEALTH"
  | "STOREFRONT"
  | "SEARCH_LOCATIONS"
  | "ADMIN_OPS"
  | "COMMERCE_CART"
  | "B2B_WHOLESALE"
  | "FINANCE_SETTLEMENTS"
  | "RETURNS_SUPPORT";

export type EndpointDefinition = {
  id: string;
  name: string;
  group: ApiGroup;
  groupLabel: string;
  path: string;
  method: "GET" | "POST";
  authRequired: boolean;
  description: string;
  expectedStatus: number[];
};

export type EndpointProbeResult = {
  status: "IDLE" | "PENDING" | "SKIPPED" | "SUCCESS" | "WARNING" | "ERROR";
  statusCode: number | null;
  statusText: string | null;
  latencyMs: number | null;
  payloadSizeBytes: number | null;
  responseHeaders: Record<string, string>;
  responseBodyPreview: string | null;
  checkedAt: string | null;
  errorMessage: string | null;
};

const responsePreviewLimitBytes = 8 * 1024;

export function formatResponseBodyPreview(rawText: string) {
  const payloadSizeBytes = new Blob([rawText]).size;
  if (payloadSizeBytes > responsePreviewLimitBytes) {
    return `${rawText.slice(0, responsePreviewLimitBytes)}\n… response preview truncated (${payloadSizeBytes} bytes total)`;
  }

  try {
    return JSON.stringify(JSON.parse(rawText), null, 2);
  } catch {
    return rawText;
  }
}

export const API_ENDPOINTS_REGISTRY: EndpointDefinition[] = [
  // 1. Core & Health
  {
    id: "health-root",
    name: "API Liveness & System Info",
    group: "CORE_HEALTH",
    groupLabel: "Core & Health",
    path: "/api/health",
    method: "GET",
    authRequired: false,
    description: "Core cluster liveness status, brand identity, and version signature.",
    expectedStatus: [200],
  },
  {
    id: "health-ready",
    name: "Database Readiness Probe",
    group: "CORE_HEALTH",
    groupLabel: "Core & Health",
    path: "/api/health/ready",
    method: "GET",
    authRequired: false,
    description: "Verifies database connection pool, redis availability, and storage health.",
    expectedStatus: [200],
  },
  {
    id: "health-live",
    name: "Process Liveness Ping",
    group: "CORE_HEALTH",
    groupLabel: "Core & Health",
    path: "/api/health/live",
    method: "GET",
    authRequired: false,
    description: "Fast health probe ping used by container orchestrators.",
    expectedStatus: [200],
  },
  {
    id: "settings-maintenance",
    name: "Platform Maintenance Status",
    group: "CORE_HEALTH",
    groupLabel: "Core & Health",
    path: "/api/settings/maintenance",
    method: "GET",
    authRequired: false,
    description: "Read maintenance mode flags and emergency operational notices.",
    expectedStatus: [200],
  },

  // 2. Storefront & Public Catalog
  {
    id: "storefront-home",
    name: "Storefront Homepage Feed",
    group: "STOREFRONT",
    groupLabel: "Storefront & Catalog",
    path: "/api/storefront/home",
    method: "GET",
    authRequired: false,
    description: "Complete dynamic homepage layout, active banners, featured categories, and spotlight products.",
    expectedStatus: [200],
  },
  {
    id: "categories-public",
    name: "Public Category Taxonomy",
    group: "STOREFRONT",
    groupLabel: "Storefront & Catalog",
    path: "/api/categories",
    method: "GET",
    authRequired: false,
    description: "Hierarchical category list with slugs, icons, and template associations.",
    expectedStatus: [200],
  },
  {
    id: "products-public",
    name: "Approved Products Catalog",
    group: "STOREFRONT",
    groupLabel: "Storefront & Catalog",
    path: "/api/products?page=1&limit=8",
    method: "GET",
    authRequired: false,
    description: "Active marketplace products feed with real-time price slabs and inventory status.",
    expectedStatus: [200],
  },
  {
    id: "storefront-deals",
    name: "Active Promotional Deals",
    group: "STOREFRONT",
    groupLabel: "Storefront & Catalog",
    path: "/api/storefront/deals",
    method: "GET",
    authRequired: false,
    description: "Active flash sales, clearance deals, and seasonal percentage discounts.",
    expectedStatus: [200],
  },
  {
    id: "cms-announcements",
    name: "Public Header Announcements",
    group: "STOREFRONT",
    groupLabel: "Storefront & Catalog",
    path: "/api/cms/announcements",
    method: "GET",
    authRequired: false,
    description: "Global announcement ticker banners displayed across portal headers.",
    expectedStatus: [200],
  },
  {
    id: "cms-popups",
    name: "Promotional Popups",
    group: "STOREFRONT",
    groupLabel: "Storefront & Catalog",
    path: "/api/cms/popup-announcements",
    method: "GET",
    authRequired: false,
    description: "Active promotional modal popups for customer visitors.",
    expectedStatus: [200],
  },

  // 3. Search & Locations
  {
    id: "search-query",
    name: "PostgreSQL Search Engine",
    group: "SEARCH_LOCATIONS",
    groupLabel: "Search & Locations",
    path: "/api/search?q=india",
    method: "GET",
    authRequired: false,
    description: "Full-text search probe across products, categories, and verified stores.",
    expectedStatus: [200],
  },
  {
    id: "search-suggestions",
    name: "Autocomplete Search Suggestions",
    group: "SEARCH_LOCATIONS",
    groupLabel: "Search & Locations",
    path: "/api/search/suggestions?q=cloth",
    method: "GET",
    authRequired: false,
    description: "Debounced typeahead search suggestions for fast client completion.",
    expectedStatus: [200],
  },
  {
    id: "locations-countries",
    name: "Market Countries Registry",
    group: "SEARCH_LOCATIONS",
    groupLabel: "Search & Locations",
    path: "/api/locations/countries",
    method: "GET",
    authRequired: false,
    description: "Active domestic and cross-border serviceable country codes and tax regimes.",
    expectedStatus: [200],
  },
  {
    id: "locations-coverage",
    name: "Location Coverage Status",
    group: "SEARCH_LOCATIONS",
    groupLabel: "Search & Locations",
    path: "/api/admin/locations/coverage",
    method: "GET",
    authRequired: true,
    description: "Pincode coverage distribution, regional hubs, and location import runs.",
    expectedStatus: [200],
  },

  // 4. Admin Management (Protected by Admin Auth)
  {
    id: "admin-dashboard",
    name: "Admin Operations Dashboard",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/dashboard",
    method: "GET",
    authRequired: true,
    description: "Platform summary metrics, order volumes, gross merchandise value, and active alerts.",
    expectedStatus: [200],
  },
  {
    id: "admin-users",
    name: "Platform Users & Role Directory",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/users?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Staff and operator accounts with assigned RBAC roles and permissions.",
    expectedStatus: [200],
  },
  {
    id: "admin-sellers",
    name: "Seller Management Directory",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/sellers?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Seller directory with verification state, business KYC, and storefront status.",
    expectedStatus: [200],
  },
  {
    id: "admin-products",
    name: "Global Product Master",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/products?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Admin product catalog review queue with moderation flags and price tracking.",
    expectedStatus: [200],
  },
  {
    id: "admin-categories",
    name: "Category & Template Master",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/categories",
    method: "GET",
    authRequired: true,
    description: "Category taxonomy including dynamic product templates and HSN mappings.",
    expectedStatus: [200],
  },
  {
    id: "admin-orders",
    name: "Platform Orders Ledger",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/orders?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Master marketplace order ledger across all split consignments.",
    expectedStatus: [200],
  },
  {
    id: "admin-audit-logs",
    name: "Security & Compliance Audit Trail",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/audit-logs?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Immutable security log of admin actions, status transitions, and data mutations.",
    expectedStatus: [200],
  },
  {
    id: "admin-settings",
    name: "Marketplace Platform Settings",
    group: "ADMIN_OPS",
    groupLabel: "Admin Platform",
    path: "/api/admin/settings",
    method: "GET",
    authRequired: true,
    description: "Configurable business parameters, commission rules, and tax thresholds.",
    expectedStatus: [200],
  },

  // 5. Commerce & Checkout
  {
    id: "cart-state",
    name: "Customer Cart State",
    group: "COMMERCE_CART",
    groupLabel: "Commerce & Cart",
    path: "/api/cart",
    method: "GET",
    authRequired: true,
    description: "Cart item collection, packaging weight calculations, and item availability.",
    expectedStatus: [200, 401],
  },
  {
    id: "cart-checkout-summary",
    name: "Checkout Pricing & Tax Engine",
    group: "COMMERCE_CART",
    groupLabel: "Commerce & Cart",
    path: "/api/cart/checkout-summary",
    method: "GET",
    authRequired: true,
    description: "Server-side pricing engine enforcing GST, shipping rate cards, and promo discounts.",
    expectedStatus: [200, 400, 401],
  },

  // 6. B2B Wholesale
  {
    id: "b2b-enquiries",
    name: "B2B Wholesale Enquiries",
    group: "B2B_WHOLESALE",
    groupLabel: "B2B Wholesale",
    path: "/api/admin/b2b-enquiries?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Bulk wholesale order inquiries, quotes, and buyer counter-proposals.",
    expectedStatus: [200],
  },
  {
    id: "b2b-analytics",
    name: "B2B Negotiation Analytics",
    group: "B2B_WHOLESALE",
    groupLabel: "B2B Wholesale",
    path: "/api/admin/b2b/analytics",
    method: "GET",
    authRequired: true,
    description: "Wholesale deal conversion rates, average order values, and commission yields.",
    expectedStatus: [200],
  },

  // 7. Finance & Settlements
  {
    id: "finance-statements",
    name: "Seller Statements & Invoices",
    group: "FINANCE_SETTLEMENTS",
    groupLabel: "Finance & Settlements",
    path: "/api/admin/finance/statements?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Bi-weekly seller settlement statements with statutory TDS (1%) and TCS (1%) deductions.",
    expectedStatus: [200],
  },
  {
    id: "finance-settlements",
    name: "Vendor Payout Batches",
    group: "FINANCE_SETTLEMENTS",
    groupLabel: "Finance & Settlements",
    path: "/api/admin/finance/settlements?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Automated vendor bank transfer batches and reconciliation journals.",
    expectedStatus: [200],
  },

  // 8. Returns & Support
  {
    id: "admin-returns",
    name: "Customer Return Requests",
    group: "RETURNS_SUPPORT",
    groupLabel: "Returns & Support",
    path: "/api/admin/returns?page=1&limit=5",
    method: "GET",
    authRequired: true,
    description: "Reverse logistics queue, item condition photos, and refund approvals.",
    expectedStatus: [200],
  },
  {
    id: "support-contact",
    name: "Support Channel Config",
    group: "RETURNS_SUPPORT",
    groupLabel: "Returns & Support",
    path: "/api/storefront/contact",
    method: "GET",
    authRequired: false,
    description: "Customer service escalation matrix, WhatsApp desk, and ticketing config.",
    expectedStatus: [200],
  },
];

export const GROUP_OPTIONS: { key: ApiGroup; label: string }[] = [
  { key: "ALL", label: "All Groups" },
  { key: "CORE_HEALTH", label: "Core & Health" },
  { key: "STOREFRONT", label: "Storefront & Catalog" },
  { key: "SEARCH_LOCATIONS", label: "Search & Locations" },
  { key: "ADMIN_OPS", label: "Admin Operations" },
  { key: "COMMERCE_CART", label: "Commerce & Cart" },
  { key: "B2B_WHOLESALE", label: "B2B Wholesale" },
  { key: "FINANCE_SETTLEMENTS", label: "Finance & Settlements" },
  { key: "RETURNS_SUPPORT", label: "Returns & Support" },
];

export function buildCurlCommand(
  apiBase: string,
  endpoint: EndpointDefinition,
  token?: string | null,
  includeToken = true,
): string {
  const fullUrl = `${apiBase.replace(/\/$/, "")}${endpoint.path}`;
  let curl = `curl -X ${endpoint.method} "${fullUrl}" \\\n  -H "Accept: application/json"`;
  if (includeToken && token) {
    curl += ` \\\n  -H "Authorization: Bearer ${token}"`;
  }
  return curl;
}

export function computeTelemetryStats(results: Record<string, EndpointProbeResult>) {
  const skipped = Object.values(results).filter((r) => r.status === "SKIPPED").length;
  const checked = Object.values(results).filter(
    (r) => r.status !== "IDLE" && r.status !== "PENDING" && r.status !== "SKIPPED",
  );
  const totalChecked = checked.length;
  const successful = checked.filter((r) => r.status === "SUCCESS").length;
  const warnings = checked.filter((r) => r.status === "WARNING").length;
  const errors = checked.filter((r) => r.status === "ERROR").length;

  const latencies = checked.map((r) => r.latencyMs ?? 0).filter((l) => l > 0);
  const avgLatency = latencies.length ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length) : 0;

  latencies.sort((a, b) => a - b);
  const p95Latency = latencies.length
    ? latencies[Math.floor(latencies.length * 0.95)] || latencies[latencies.length - 1]
    : 0;
  const minLatency = latencies.length ? latencies[0] : 0;
  const maxLatency = latencies.length ? latencies[latencies.length - 1] : 0;

  const healthScore = totalChecked > 0 ? Math.round((successful / totalChecked) * 100) : 100;

  return {
    total: API_ENDPOINTS_REGISTRY.length,
    totalChecked,
    skipped,
    successful,
    warnings,
    errors,
    avgLatency,
    p95Latency,
    minLatency,
    maxLatency,
    healthScore,
  };
}
