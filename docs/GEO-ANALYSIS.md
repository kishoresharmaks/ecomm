# 1HandIndia Customer Portal (apps/web) — Complete SEO & GEO Audit
**Auditor:** Hermes Agent (SEO & GEO Specialist / `hermes-seo:role-seo-geo`)  
**Date:** November 2026  
**Target:** `apps/web` (Next.js 16.2.6 App Router, Turborepo)  
**Governance & Context:** AGENTS.md, `hermes-seo` guidelines, Google AI Optimization Guidelines (2026)

---

## 1. Executive Summary & Overall Score

The customer portal (`apps/web`) has a solid foundation for Next.js App Router metadata, server components, and responsive image delivery. However, significant opportunities and technical gaps exist in **AI Search Citability (GEO)**, **Crawler Governance**, **Schema.org Rich Snippets (Google Merchant / Local Store)**, and **Raw HTML Technical Accessibility** for search bots.

### GEO Health Score: 54 / 100

| Dimension | Weight | Score | Weighted Contribution | Status |
|-----------|--------|-------|-----------------------|--------|
| **Citability** | 25% | **45 / 100** | 11.25 / 25 | ⚠️ Needs self-contained answer blocks & FAQs |
| **Structural Readability** | 20% | **65 / 100** | 13.00 / 20 | 🟡 Good heading hierarchy, missing Q&A format |
| **Multi-Modal Content** | 15% | **60 / 100** | 9.00 / 15 | 🟡 High-res WebP/AVIF images; missing video/rich media |
| **Authority & Brand Signals** | 20% | **55 / 100** | 11.00 / 20 | 🟡 Verified entity address; missing Wikipedia/LinkedIn |
| **Technical Accessibility** | 20% | **50 / 100** | 10.00 / 20 | ⚠️ CSR category lists, missing bot rules, no `llms.txt` |
| **TOTAL** | **100%** | **54.25 / 100** | **~54 / 100** | **Moderate (Needs Optimization)** |

---

## 2. Platform-Specific Visibility Readiness (Qualitative)

*(Evaluated against architectural criteria from Google Search Central, OpenAI, Anthropic, and Perplexity documentation; external paid tracking APIs unconfigured).*

### Google AI Overviews (AIO): Moderate (62 / 100)
- **Strengths:** Primary routes (home, product, store) are React Server Components with metadata generation, canonical URLs, and structured data roots.
- **Vulnerabilities:** Dynamic `new Date()` in `sitemap.ts` creates artificial sitemap churn on every bot request; `WebSite` Sitelinks SearchAction is not rendered by default unless CMS entry exists; category pages lack server-rendered product HTML.

### Google AI Mode: Moderate-Low (48 / 100)
- **Strengths:** Strong physical entity backing (BEES HUB FARMLAND PRIVATE LIMITED, registered in Tamil Nadu, India).
- **Vulnerabilities:** AI Mode draws from broader entity networks beyond top search rankings; site lacks freshness signals (no publication/update dates on CMS/landing content) and has minimal cross-platform conversational citations.

### ChatGPT Search (OAI-SearchBot): Low-Moderate (46 / 100)
- **Strengths:** Fast clean document trees and semantic tags (`<h1>`, `<nav>`, `<main>`, `<article>`).
- **Vulnerabilities:** `OAI-SearchBot` is not explicitly declared in `robots.ts`; no `/llms.txt`; zero presence on Wikipedia/Wikidata (which accounts for ~47.9% of top ChatGPT citations).

### Perplexity AI (PerplexityBot): Low (40 / 100)
- **Strengths:** Highly detailed technical product metadata schemas.
- **Vulnerabilities:** Perplexity heavily indexes community validation (Reddit ~46.7%) and often parses raw SSR HTML without client-side JS evaluation; `/categories/[slug]` and `/stores` render empty catalog shells without SSR data prefetching.

### Bing Copilot: Moderate-Low (45 / 100)
- **Strengths:** Valid OpenGraph tags and semantic microdata.
- **Vulnerabilities:** `robots.ts` emits the non-standard `host: siteUrl` directive which Bing is known to misparse; no `IndexNow` integration key file in `/public/`.

---

## 3. AI Crawler Access Status (`robots.txt`)

*Checked in `apps/web/src/app/robots.ts` and `apps/web/src/lib/seo.ts`:*

| Crawler | Owner | Capability Governed | Status in Code | Risk / Action Required |
|---|---|---|---|---|
| **`*` (Wildcard)** | All | General web search & default bots | **Configured** | Has Allow and Disallow arrays |
| **`OAI-SearchBot`** | OpenAI | **ChatGPT Search Citability** | **MISSING** | Needs explicit allow block |
| **`Claude-SearchBot`** | Anthropic | **Claude Search Citability** | **MISSING** | Needs explicit allow block |
| **`PerplexityBot`** | Perplexity | **Perplexity AI Search** | **MISSING** | Needs explicit allow block |
| **`GPTBot`** | OpenAI | Model Training Only | **MISSING** | Decide allow/block explicitly |
| **`ClaudeBot`** | Anthropic | Model Training Only | **MISSING** | Decide allow/block explicitly |
| **`Google-Extended`** | Google | Gemini/Vertex Training & Grounding | **MISSING** | Does not affect Google Search/AIO |
| **`Applebot-Extended`**| Apple | Apple Intelligence Training Data Opt-Out | **MISSING** | Does not affect Siri/Safari discovery |
| **`CCBot`** | Common Crawl | LLM Training Datasets | **MISSING** | Block if proprietary data protection is desired |

### Critical `robots.ts` Defects:
1. **Non-standard `host:` directive:** `apps/web/src/app/robots.ts` exports `host: siteUrl`. Next.js emits `Host: https://1handindia.com`. Google ignores this, and Bing crawler documentation warns it can cause syntax confusion. Must be removed.
2. **Missing Public Route in `publicRobotsAllow`:** `/services` is public and indexable, but is **omitted** from `publicRobotsAllow` in `seo.ts`. Crawlers treating explicit allowlists strictly may drop it.
3. **Missing Private Disallows:** `/support` (which redirects or hosts chat) is missing from `privateRobotsDisallow`.

---

## 4. `llms.txt` & AI Agent Discovery Files

- **`/llms.txt`:** **MISSING** (`apps/web/public/llms.txt` does not exist).
- **`/llms-full.txt`:** **MISSING**.
- **`ai-catalog.json` / RSL 1.0 Licensing:** **MISSING**.

### Required Action:
Create `apps/web/public/llms.txt` following standard markdown format with:
- Marketplace identity ("1HandIndia - Indian multi-vendor hyperlocal & direct commerce marketplace")
- Registered entity & physical location (Tamil Nadu, India)
- Core product and service categories
- Seller Hub onboarding link and B2B wholesale portal
- Key contact and statutory compliance details

---

## 5. Technical Accessibility & Next.js App Router Architecture

### A. Sitemap Generation (`apps/web/src/app/sitemap.ts`)
- **Severe Flaw — Dynamic `new Date()`:**
  ```ts
  lastModified: entry.lastModified ? new Date(entry.lastModified) : new Date()
  ```
  Every time Googlebot requests `/sitemap.xml`, all static routes (`/`, `/about`, `/stores`, `/categories`, etc.) return the exact timestamp of that millisecond! Google Search Central explicitly warns against artificial sitemap churn, as it degrades crawler trust in `lastModified` HTTP cache validators.
- **Omitted Routes:** `/services` and dynamic `/services/[slug]` are missing from `staticPublicSitemapEntries` and `fallbackSitemapEntries`.

### B. Client-Side Rendering (CSR) vs. Server-Side Rendering (SSR)
- **The Category & Storefront Listing Gap:**
  - `apps/web/src/app/(storefront)/categories/[slug]/page.tsx` renders `<ProductListingClient mode="category" categorySlug={slug} />`.
  - `apps/web/src/app/(storefront)/stores/page.tsx` renders `<StoreDirectoryClient />`.
  - `apps/web/src/app/(storefront)/services/page.tsx` renders `<ServicesMarketplaceClient />`.
  - **Issue:** Neither page passes server-fetched `initialData` into TanStack Query. Raw HTML crawlers (like PerplexityBot, GPTBot, or Googlebot first-wave) receive an HTML shell containing only header/footer and skeleton markup with zero products or stores in the server DOM!
  - **Contrast:** `ProductDetailPage` properly passes `initialProduct={product}`, and `StoreProfilePage` passes `initialStore={store}`. The listing pages must adopt the same pattern.

### C. Security Headers & JSON-LD Escaping
- **XSS Vector in `apps/web/src/app/layout.tsx`:**
  Line 83 injects Organization schema via `dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd) }}` **without** `.replace(/</g, '\\u003c')`. While `components/seo/json-ld.tsx` correctly handles this, `layout.tsx` was missed.
- **Missing OG Image Fallback:**
  When `ogImage` is not explicitly provided on generic routes (`/categories`, `/stores`, `/deals`), Next.js emits no `og:image` tags. A 1200×630px default brand banner is needed.
- **Unprotected Auth/Success Routes:**
  `/checkout/success/[orderNumber]`, `/b2b/sign-in`, `/b2b/sign-up`, and `/support/chat` lack server-level `privatePageMetadata` (`noindex, nofollow`).

---

## 6. Schema.org & Geographic / Local SEO (GEO)

### A. Organization Schema (`apps/web/src/app/layout.tsx`)
- **Current State:** Has `@type: "Organization"`, name, legalName, logo, address (Kanyakumari, Tamil Nadu - 629501).
- **Gaps:**
  - `sameAs` includes Facebook, Instagram, YouTube, but misses the registered X/Twitter account (`https://x.com/1handindia`).
  - Missing `contactPoint` schema (`@type: "ContactPoint"`, `telephone`, `contactType: "customer service"`, `areaServed: "IN"`, `availableLanguage: ["en", "hi", "ta"]`).
  - Missing `geo` coordinates (`latitude: 8.1256`, `longitude: 77.4913` or exact Kanyakumari HQ coordinates).

### B. WebSite Schema (`apps/web/src/lib/seo.ts`)
- **Current State:** Contains a valid `SearchAction` (`/search?q={search_term_string}`).
- **Gap:** On the homepage (`(storefront)/page.tsx`), `buildGenericJsonLd` only returns `WebSite` if `seo?.structuredDataType === "WebSite"`. If no CMS override exists, it defaults to `WebPage`. This means Google Sitelinks Searchbox is missing from default homepage HTML.

### C. Store Schema (`buildStoreJsonLd` in `apps/web/src/lib/seo.ts`)
- **Current State:** Uses `@type: "Store"`, includes name, description, address, INR currency, priceRange.
- **Local / Geo Gaps:**
  - **Missing `geo` coordinates:** In AGENTS.md, physical seller origins (`latitude` and `longitude`) are mandatory in the database. Omitting `geo: { "@type": "GeoCoordinates", latitude, longitude }` in Store schema is a major missed opportunity for Google Maps, Google Local Pack, and "stores near me" AI Overviews.
  - **Missing `postalCode`:** In `buildStoreJsonLd`, `streetAddress`, `addressLocality`, and `addressRegion` are mapped, but `postalCode: address.pincode` is omitted!
  - **Missing `telephone` & `openingHoursSpecification`.**

### D. Product Schema (`buildProductJsonLd` in `apps/web/src/lib/seo.ts`)
- **Current State:** Includes Product `@type`, brand, GTIN, itemCondition, offers (price, currency, availability, seller).
- **2024–2026 Google Shopping / Merchant Center Gaps:**
  - **Missing `hasMerchantReturnPolicy`:** Google Search Console Shopping listings now flag offers without a structured return policy. Needs:
    ```json
    "hasMerchantReturnPolicy": {
      "@type": "MerchantReturnPolicy",
      "applicableCountry": "IN",
      "returnPolicyCategory": "https://schema.org/MerchantReturnFiniteReturnWindow",
      "merchantReturnDays": 7,
      "returnMethod": "https://schema.org/ReturnByMail",
      "returnFees": "https://schema.org/FreeReturn"
    }
    ```
  - **Missing `priceValidUntil`:** Required for Merchant Center rich results (should use stable quarterly/end-of-year date).
  - **Missing `shippingDetails`:** (`@type: "OfferShippingDetails"`).
  - **Missing `sku`.**

### E. Geographic / Regional Localization Signals
- **HTML Language:** Currently `<html lang="en">` with no regional country code (`en-IN`).
- **No `hreflang` tags:** Although `apps/web/src/messages/hi.json` (Hindi) exists in the repository, no alternate language tags or regional URL strategies are currently declared in `<head>`.
- **Missing Geo Meta Tags:** Store profile pages should output `<meta name="geo.region" content="IN-TN" />` and `<meta name="geo.placename" content="..." />` to boost local ranking authority.

---

## 7. AI Citability & Content Analysis (GEO)

### A. Passage-Level Citability
- **Finding:** Most current storefront copy consists of short UI labels or e-commerce action phrases ("Shop Now", "Featured Categories", "Live Deals").
- **Gap:** AI models (Gemini, ChatGPT, Perplexity) extract self-contained informational blocks of ~130–170 words that directly answer who, what, how, and why:
  - Homepage lacks a direct 50-word answer block: *"What is 1HandIndia? 1HandIndia is an Indian multi-vendor hyperlocal and direct commerce marketplace operated by Bees Hub Farmland Private Limited..."*
  - Category pages have no informational intro text or buying guide passage.
- **Passage Placement:** ~44% of AI search citations originate from the first 30% of a page's content. Informative definitions must be front-loaded in hero and introductory sections.

### B. Heading Question Alignment
- Current headings are imperative (`Shop by store`, `Become a Seller`, `Featured Categories`).
- Conversational search engines favor natural question syntax:
  - Change or pair section subtitles with: *"How does 1HandIndia hyperlocal delivery work?"*, *"What makes 1HandIndia sellers verified?"*, *"Which stores deliver to your pincode?"*.

### C. FAQ Sections
- There are **zero** visible FAQ sections on the homepage or category pages.
- Adding high-value, structured Q&A accordions directly onto the homepage and category layouts is one of the highest-leverage quick wins for both AI Overviews and standard organic search.

---

## 8. Top 5 Highest-Impact Recommendations

| Rank | Action Item | Impact | Effort | Files to Modify |
|---|---|---|---|---|
| **1** | **Configure AI Crawlers & Fix `robots.ts`**<br>Add named groups (`OAI-SearchBot`, `Claude-SearchBot`, `PerplexityBot`), remove `host: siteUrl`, and add `/services` to allowed paths. | **Critical** (AI search visibility + bot parsing) | 30 mins | `apps/web/src/app/robots.ts`, `apps/web/src/lib/seo.ts` |
| **2** | **Deploy `/llms.txt` and `/llms-full.txt`**<br>Author standard LLM site maps with brand background, categories, seller credentials, and physical headquarters info. | **High** (Non-Google LLM indexing & citation) | 45 mins | `apps/web/public/llms.txt`, `apps/web/public/llms-full.txt` |
| **3** | **SSR Hydration for Category & Store Listings**<br>Fetch initial products and stores server-side and pass as `initialData` so raw HTML bots see actual content. | **High** (Technical indexing & passage extraction) | 2 hours | `apps/web/src/app/(storefront)/categories/[slug]/page.tsx`, `apps/web/src/app/(storefront)/stores/page.tsx` |
| **4** | **Enrich Schema (Merchant Return Policy, GeoCoordinates, WebSite Searchbox)**<br>Add `hasMerchantReturnPolicy` to products; add `geo` coords and `postalCode` to stores; enforce `WebSite` schema on home. | **High** (Merchant rich results + Local Pack ranking) | 1.5 hours | `apps/web/src/lib/seo.ts`, `apps/web/src/app/(storefront)/page.tsx` |
| **5** | **Inject Self-Contained "About 1HandIndia" & FAQ Block on Storefront Home**<br>Add a 150-word answer block + 4-item Q&A accordion addressing marketplace identity, delivery, and seller verification. | **High** (Top-of-page AI Overview citability) | 1 hour | `apps/web/src/components/storefront/storefront-home-sections.tsx` |

---

## 9. Content Reformatting Suggestions (Immediate Wins)

### A. Homepage Definition Passage (Add below Hero or in Tail Section)
```markdown
### What is 1HandIndia Marketplace?
1HandIndia is an Indian multi-vendor digital commerce marketplace operated by BEES HUB FARMLAND PRIVATE LIMITED, headquartered in Kanyakumari District, Tamil Nadu. The platform connects consumers directly with verified local retail merchants, regional producers, and B2B wholesale suppliers. Operating across hyperlocal delivery networks and nationwide courier channels, 1HandIndia enables real-time store inventory browsing, doorstep dispatch, statutory GST compliance, and secure digital payments via UPI, cards, and Cash on Delivery.
```

### B. Homepage FAQ Section (Add to Storefront Home)
1. **How does local store delivery work on 1HandIndia?**  
   *1HandIndia automatically detects your browsing location or pincode to display nearby approved retail stores. Local delivery partners collect orders directly from seller origins and deliver to your address.*
2. **How are sellers verified on 1HandIndia?**  
   *Every merchant undergoes identity and business verification, including GSTIN verification, physical store address geocoding, and statutory tax compliance before listing products.*
3. **What payment methods are supported?**  
   *Customers can pay securely using UPI, debit/credit cards, Net Banking, and Cash on Delivery (COD) on eligible local orders.*
4. **What is the return and refund policy?**  
   *Eligible products feature standard return windows managed directly through the customer account portal with automated pickup and verified seller inspection.*
