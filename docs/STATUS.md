# 1HandIndia - Project Status

Moved out of `AGENTS.md` so the rules file stays short. Update this file (not AGENTS.md) when features land or verification changes.
Last carried over from AGENTS.md: 2026-06-08 (entries below dated 2026-05-26 are historical; refresh the "Known gaps" section after the next verification pass).

## Foundation & Scope

- Documentation workspace prepared; Phase 1 documents retained for budget/approval history.
- Active governance requires full production implementation of any selected feature.
- Product technology stack is locked. Approved project budget: INR 200,000.
- UI screen list and database plan prepared.
- Brand palette locked for all web portals: primary `#ED3500`, secondary `#FFFCFB`.
- Stack: Turborepo, Next.js web app, NestJS API, worker app, shared packages, PostgreSQL, Prisma, Clerk.

## Implemented Modules

### Auth
- Clerk frontend sessions for customer/seller/B2B with stale-token refresh/retry and production-safe session-expired copy; API token verification, app user sync, local-dev fallback headers (non-admin only), RBAC guards and role checks.
- Clerk JWT verification fixed for local dev (matching keys required; `CLERK_JWT_KEY` supported).
- Admin uses standalone email/password login with DB-backed admin session tokens. Admin-only API routes do not accept Clerk sessions or local-dev headers.
- `/admin` shows the standalone login when signed out, returns to the requested route after login, revalidates stored sessions via `/api/admin/auth/me`, and shows the full sidebar only after admin authentication.

### Customer
- Account overview, profile, addresses, wishlist, cart, checkout, order placement, order history/detail, cancellation, public order tracking, support requests - frontend and backend.
- Fixed: concurrent customer/wishlist creation, default address promotion, suspended-seller checkout/wishlist blocks, stale stock decrement, unavailable variant selection, read-only profile email.
- Storefront: product listing/detail, cart, checkout, order success, tracking, CMS policy pages, CMS homepage banners/sections, public support/contact, public stores (`/stores`, `/stores/[slug]`).

### Payments
- Buyer checkout platform fee (percentage-of-subtotal or fixed-per-order) is separate from seller commission/settlement fees; saved atomically via admin settings; checkout/cart read server-priced totals; orders store INR plus buyer-currency fee snapshots.
- `/admin/payments`: Razorpay test/live mode, key ID/secret, webhook secret, COD enablement/max value/instructions, bank transfer, manual payment.
- Razorpay orders created server-side; storefront opens Razorpay Checkout; callback signatures verified server-side; verified captured payments mark order `PAID`; COD stays `PENDING`; webhook raw-body signature validation; late failed webhooks cannot downgrade a paid payment; duplicate checkout submits blocked transactionally.

### Finance Manager workspace (`/finance`)
- `FINANCE` users sign in with standalone credentials; admins can also access; finance users are blocked from admin-only routes.
- Covers dashboard metrics, COD collection verification, bank transfer verification (UTR/reference), payment status control, settlements, payouts, ledger, statements, reports, payment settings, platform fee controls.

### Seller center
- Onboarding/registration, pending/approved states, dashboard, viewport-aware sidebar, profile editing with normalized location selectors, asset-key-based logo/banner/product images, product list/create/edit/archive, order list/detail, seller order status updates, manual delivery updates, B2B enquiry response, sales reports.
- Fulfilment: status changes update the seller split transactionally, roll up order/delivery status, write seller/order/delivery timeline events, preserve payment status, keep settlement eligibility aligned for delivered paid orders, and return only that seller's own items/split.
- Seller finance: admin-managed commission/GST/TDS/TCS/platform-fee rules, settlement drafts, payout approval/mark-paid, append-only seller ledger, downloadable statements, read-only wallet/payout/statement pages.
- Seller-requested manual payouts: private bank/UPI details, eligible delivered/paid availability, request of the full eligible amount, transactional locking of order splits to prevent duplicates; admin approve/reject/mark-paid with references, audit logs, events, statements, ledger posting.

### Delivery partner workspace (`/delivery/*`)
- Admin assigns an active `DELIVERY_PARTNER` from the order delivery form; partners see only assigned orders; progress/tracking/date/note updates roll into order/delivery/seller timelines.
- Partners record COD cash collected (amount + note); admin verifies/rejects from admin order detail before COD becomes `PAID`.

### B2B buyer portal (`/b2b/*`)
- `/b2b`, register, company-profile, enquiries (list/new/detail), sign-in, sign-up. First-time business profile onboarding from a signed-in customer account, normalized procurement addresses, enquiry search/filter, creation, response display, buyer cancellation and quotation confirmation.
- Status workflow enforced: seller/admin response -> `RESPONDED`; buyer confirm -> `BUYER_CONFIRMED`; admin approve -> `ADMIN_APPROVED`; admin finalise -> `FINALISED`. Seller responses and buyer cancellations lock after buyer confirmation.

### Admin control panel
- Dashboard (compact command-center layout; `/admin` hides the normal page-title band), customers, users/roles (chip-based role management, responsive), sellers, seller approvals, products/approvals, orders/detail, B2B enquiries, business buyers, support, CMS pages/banners/sections, categories, reports, locations/import coverage, notifications, payment readiness, storage readiness, audit logs, platform settings.
- Homepage banners and sections use guided non-JSON forms (managed image upload/preview; featured category/product/store pickers); published items feed the storefront via `GET /api/cms/banners` and `GET /api/cms/homepage-sections`.
- Remove/delete semantics: users/customers/business buyers disabled, sellers suspended, orders/B2B/support closed or cancelled via status workflows, categories/products archived, CMS pages archived, CMS banners/sections deleted (audit-backed).
- Branded Headless UI confirmation modals guard destructive/lifecycle actions across customer, seller, B2B, admin and finance flows; no native `confirm`/`alert`/`prompt` in app source.
- Reports exclude cancelled orders from revenue metrics and use DB aggregates for seller/product totals.

### Notifications / email
- App-owned account, seller, product, order, payment, B2B and support emails create notification logs (rendered subject/body, context variables, provider id/error, status, retry). Providers: SMTP bridge/dev log, Brevo, Resend, SendGrid. Clerk/provider-side emails stay outside app logs by design. Event matrix: `docs/IndiHub_EMAIL_NOTIFICATION_TRACKING.md`.

### Locations & currency
- DB-backed countries, states, cities, local areas, import/refresh runs, admin coverage view, async local-area search selectors (selected labels like `Mettu Street (636001)` keep searching by name/pincode).
- India data loaded in the dev DB: 36 states/UTs, 631 district/city nodes, 154k+ local-area/pincode rows via the CSV import path (API path was rate-limited).
- Multi-country/currency readiness for India, UAE, US, UK, Singapore; Frankfurter FX provider with DB caching.

### Backend hygiene
- Array-form `$transaction([...])` removed from `apps/api/src`; read-only finance collection listing no longer uses an interactive transaction; seller order status transactions avoid full relation fan-out reads; API tests pass with Node deprecations as failures.
- Seeds are production-safe (schema-only by default); seed no longer overwrites existing `Setting`/`EmailSetting` rows; settings readers coerce legacy value types.

## Verification History (condensed)

Standard gate set used throughout (all passing at last run):
`pnpm db:validate`, `pnpm --filter @indihub/api typecheck|lint|test|build`, `pnpm --filter @indihub/web typecheck|lint|test|build`.
Last recorded counts: API 20 test files / 75 tests; web 3 test files / 6 tests (stale Clerk token retry, auth error sanitisation, local-area label search normalization, admin setting value coercion).

Dated passes (2026-05-26 unless noted): modal/docs refresh; payment admin/COD/concurrency; homepage CMS storefront (draft records stay hidden); seller auth expiry polish; seller manual payout request (`db:generate`, `db:push` also run); seller order status/timeline; customer payment and seller fulfilment; delivery partner workspace; delivery COD collection (collection recorded, payment stays `PENDING` until admin verification, then `PAID` and settlement-eligible); admin dashboard/runtime export fix (`CodCollectionStatus`, API smoke-started on port 4011); admin dashboard compact layout; platform settings persistence; admin checkout/payment toggle UX; email notification tracking; Finance Manager workspace; Brevo provider; settings persistence hardening; settings readback hardening; production seed safety; local-area selector UX fix.
- 2026-10-09: Storefront & SEO Indexability Hardening — removed root-layout hardcoded canonical URL collision that caused search crawler deduplication back to homepage; enriched Schema.org JSON-LD (`Store`, `LocalBusiness`, `OnlineStore`, `Product`, `BreadcrumbList`); configured Google Search Console environment identifier fallback; added SSR initialData hydration for store (`/stores/[slug]`) and product (`/products/[slug]`) pages to deliver full markup to web crawlers; expanded sitemap limits to 1000 items each; verified `@indihub/web` (228 tests passing) and `@indihub/api` typecheck & lint.
- 2026-10-15: Mobile Customer & Delivery App Reliability & Play Store Compliance — Customer app: fixed 4 splash screen defects (windowSplashScreenBackground XML drawable resolution, Expo splash config, SplashScreen.hideAsync timing, and layout remounting guard); verified edge-to-edge and orientation compliance for Android 15/16. Delivery app: fixed login stuck state and transition crash by permanently mounting the Expo Router `<Stack>` navigator and switching blocking loader/error states to absolute overlay views; added dedicated full-screen signing-in workspace loader in `sign-in.tsx`; removed race condition redirect in sign-in screen; secured nullable optional chaining in tabs (`wallet.tsx`, `index.tsx`, `returns.tsx`); verified `@indihub/mobile-delivery` and `@indihub/mobile-customer` typecheck & lint passing.
- 2026-10-19: Google Play Console Pre-Launch Report Optimisations — Enabled R8 optimized resource shrinking (`android.enableResourceOptimizations=true`) in `gradle.properties` to address resource shrinker recommendations and reduce bundle footprint; declared `android:resizeableActivity="true"` in `AndroidManifest.xml` for large screen and foldable compliance; verified third-party origin of edge-to-edge and bitmap decoding warnings (React Native core, Razorpay SDK, Firebase Messaging); verified `@indihub/mobile-customer` typecheck & lint passing.
- 2026-10-19: Mobile Seller App (`@indihub/mobile-seller`) Feature Audit & Google Play Store Readiness — Integrated Android Skills into `.agents/skills/android-skills/`. Completed comprehensive end-to-end feature audit across Seller Dashboard, Product Catalogue (with comprehensive variant/GST/HSN creation & image upload), Order Fulfilment, Finance & Wallet Payouts, B2B Enquiries/Orders, Services & Bookings, Sales Analytics, Coupons, Deals, Reviews, Subscriptions, and Account Deletion/Privacy. Fixed root layout navigation architecture to permanently mount the `<Stack>` navigator with 24 routes and overlay auth loaders; fixed `sso-callback.tsx` redirect to `/(tabs)`; restored sign-in immediate navigation; added privacy policy URL in `app.config.js`; added `android:resizeableActivity="true"` in `AndroidManifest.xml` for large screen/foldable compliance; removed deprecated splash screen item in `styles.xml`; enabled AGP 8+ R8 optimized resource shrinking (`android.enableResourceOptimizations=true`) in `gradle.properties`; enabled release minification and resource shrinking in `build.gradle`; added comprehensive keep rules in `proguard-rules.pro`. Verified `@indihub/mobile-seller`: typecheck passed (0 errors), lint passed (0 errors), 86 unit tests across 21 files passed.
- 2026-10-19: Mobile Seller App (`@indihub/mobile-seller`) Bottom Navigation Gap Elimination — Diagnosed root cause of empty ~80-110px dead gap above the bottom navigation bar across all tab screens: `<Screen>` in `screen.tsx` was unconditionally applying `compactTabBarHeight = 56 + insets.bottom` to the outer non-scrolling content container and scroll views, despite the tab bar being a standard in-flow bottom element that already handles `insets.bottom`. Updated `screen.tsx` to detect `(tabs)` context via `useSegments()` and assign `paddingBottom: 0` for non-scroll lists (allowing FlatLists in Products, Orders, Services, and Profile to seamlessly fill the viewport to the tab bar's top border) and `spacing.xl` for scroll containers. Verified `@indihub/mobile-seller`: typecheck passed (0 errors), lint passed (0 errors), 86 unit tests across 21 files passed.
- 2026-11-01: Storefront SEO & GEO (Generative Engine Optimization) Hardening — Implemented high-impact governance fixes (Rank 1 & 2): updated `apps/web/src/app/robots.ts` to configure explicit rule groups for AI Search citability crawlers (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`) and AI training bots (`GPTBot`, `ClaudeBot`, `CCBot`, `Google-Extended`, `Applebot-Extended`, `cohere-ai`) while strictly disallowing private portals; removed non-standard `host: siteUrl` directive; added `/services` to `publicRobotsAllow`; added `/support` and `/security` to `privateRobotsDisallow`; fixed dynamic `new Date()` sitemap churn by deploying deterministic `staticSitemapDefaultDate` in `apps/web/src/app/sitemap.ts`; expanded fallback sitemap generation to crawl public `/services`; deployed comprehensive standard `/llms.txt` and deep documentation `/llms-full.txt` in `apps/web/public/` for LLM search indexing and RSL 1.0 discovery; bypassed proxy processing for LLM text files. Verified `@indihub/web`: typecheck passed (0 errors), lint passed (0 errors), 229 unit tests across 54 files passed.
- 2026-11-01: Mobile Delivery App (`@indihub/mobile-delivery`) Direct Camera Proof Capture & Profile Redesign — Implemented P1 camera shutter integration in `proof-upload.ts` adding `captureDeliveryProofCamera()`, `pickDeliveryProofGallery()`, and multi-source `pickDeliveryProofImage(source: "camera" | "gallery" | "prompt")`; wired direct 1-tap camera shutter and gallery buttons into `orders/[orderNumber].tsx` and `returns/[requestNumber].tsx` (pickup and seller warehouse receipt proof); redesigned `profile.tsx` with Apple UI & Callstack best practices; isolated text input focus state preventing Android soft keyboard auto-closing. Verified `@indihub/mobile-delivery`: typecheck passed (0 errors), lint passed (0 errors), 34 unit tests across 5 files passed.
- 2026-11-01: Doorstep Security Handover PIN System (Local Delivery Partner) — Implemented zero-SMS 4-digit security PIN verification for all `LOCAL_DELIVERY_PARTNER` forward deliveries; implemented deterministic HMAC-SHA256 derivation (`resolveOrderHandoverPin`) ensuring zero DB migrations and instant synchronization between customer view and API verification; added `handoverPin` to `UpdateDeliveryDto` and enforced strict server-side validation in `orders.service.ts` (`assertHandoverPin`) rejecting invalid or missing PINs with audit note stamping (`[PIN Verified: XXXX]`); exposed PIN to authenticated customer order tracking in `order-detail-client.tsx`; hid PIN from delivery partner query responses to prevent self-verification spoofing; added 4-digit numeric input with validation in driver app `orders/[orderNumber].tsx`. Verified `@indihub/api`: typecheck passed (0 errors), lint passed (0 errors), 16 unit tests passed; `@indihub/mobile-delivery`: typecheck passed (0 errors), lint passed (0 errors), 34 unit tests passed; `@indihub/web`: typecheck passed (0 errors).
- 2026-11-01: Customer Auth Routing & 404 Resolution — Resolved 404 Page Not Found on `/login` and `/register` by deploying alias route handlers and Next.js redirects (`/login` -> `/sign-in`, `/register` -> `/sign-up`, `/signin` -> `/sign-in`, `/signup` -> `/sign-up`) with query param preservation (`redirect_url` and `redirect`); updated `auth-page-client.tsx` to safely consume both `?redirect_url=` and `?redirect=`; fixed `chat-widget.tsx` guest links to point directly to `/sign-in` and `/sign-up`; added `/login` and `/register` to `privateRobotsDisallow`. Verified `@indihub/web`: typecheck passed (0 errors), lint passed (0 errors), 229 unit tests across 54 files passed.
- 2026-11-03: Seller Products Archived Filter & Unarchive Restoration Lifecycle — Diagnosed root cause of empty product list when filtering by `ARCHIVED` status in the Seller Hub: `listSellerProducts` and `listAdminProducts` in `products.service.ts` unconditionally enforced `deletedAt: null`, which contradicted the product archive lifecycle (`status = ARCHIVED` and `deletedAt = new Date()`). Updated both query builders to omit `deletedAt: null` when `query.status === ProductStatus.ARCHIVED` while retaining `deletedAt: null` for active/all views to keep active catalogues clean; updated `getSellerProduct` to allow sellers to view their archived product details. Implemented `unarchiveSellerProduct` and `unarchiveAdminProduct` (`POST /api/seller/products/:productId/unarchive` and `POST /api/admin/products/:productId/unarchive`) which resets `deletedAt: null`, restores approved products directly to `ACTIVE` (or `DRAFT` if unapproved), re-enqueues the search index, logs audit trails, and invalidates storefront caches. In the Seller Hub UI (`seller-products-client.tsx`), added the "Unarchive" action button with confirmation dialog for archived items while hiding the redundant Archive button. Verified: `@indihub/api` 19 tests passed (0 errors), `@indihub/web` 237 tests passed across 55 files (0 errors), typecheck passed on both packages.


## Known Gaps / Caveats

- Browser/manual QA was not run in the latest recorded pass (no web+API dev server pair started for a full interactive session). Code/build/API gates were green.
- Real Razorpay activation needs an approved account, valid test/live keys, Dashboard webhook URL/secret for the deployed domain, and a real test-mode transaction.
- Provider accounts (Razorpay, email provider, public/private storage, production DB, production Clerk keys, production domain/CORS) are configured only when the client is ready.

## Recommended Next Work

- Browser-level end-to-end QA across auth sync, customer checkout, seller approval/product management, B2B enquiries, admin reports/settings, support and location selectors, with web and API servers running together.
- Provider account configuration as above.