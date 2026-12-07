# Google Play Store — Closed Testing Submission Pack (`1HandIndia Delivery`)

Ready-to-use configuration, store listing copy, Data Safety answers, reviewer instructions, and EAS commands for submitting `@indihub/mobile-delivery` (`com.onehandindia.delivery`) to Google Play **Closed Testing (`alpha`)**.

---

## 1. Pre-Build Account & Secret Checks (Run First)

> [!IMPORTANT]
> Current local EAS session is logged in as `krishkishore`, which does not have read/build access to `AppEntity[e77779de-aa9a-447c-a0eb-91802cf2deb0]` (`owner: onehandindiasteam`). Log in as `onehandindiasteam` (or grant `krishkishore` Admin/Developer access on the `onehandindiasteam` Expo organization) before running `eas`.

```powershell
cd "e:\PROJECT WORKS\Clients\ecomm\apps\mobile-delivery"

# 1. Switch to the approved Expo account owning onehandindiasteam
npx.cmd eas-cli@latest logout
npx.cmd eas-cli@latest login
npx.cmd eas-cli@latest whoami
npx.cmd eas-cli@latest project:info

# 2. Verify production secrets exist in EAS (GOOGLE_SERVICES_JSON + Sentry)
npx.cmd eas-cli@latest env:list --environment production
```

If Sentry variables are not yet listed in `env:list --environment production`:

```powershell
npx.cmd eas-cli@latest env:create --environment production --name EXPO_PUBLIC_SENTRY_DSN --value "<your-delivery-sentry-dsn>" --visibility plaintext --scope project
npx.cmd eas-cli@latest env:create --environment production --name SENTRY_ORG --value "<your-sentry-org>" --visibility plaintext --scope project
npx.cmd eas-cli@latest env:create --environment production --name SENTRY_PROJECT --value "<your-sentry-project>" --visibility plaintext --scope project
npx.cmd eas-cli@latest env:create --environment production --name SENTRY_AUTH_TOKEN --value "<your-sentry-auth-token>" --visibility secret --scope project
```

If `GOOGLE_SERVICES_JSON` is missing from `env:list --environment production`:

```powershell
npx.cmd eas-cli@latest env:create --environment production --name GOOGLE_SERVICES_JSON --value .\google-services.json --type file --scope project
```

Verify remote Android signing credentials (and move local `.jks` out of the repo folder into a safe backup):

```powershell
npx.cmd eas-cli@latest credentials --platform android
```

---

## 2. Build & Submit to Closed Testing (`alpha`)

`eas.json` is configured with:
- `build.production.android.buildType = "app-bundle"` (`autoIncrement: true`, `appVersionSource: "remote"`)
- `submit.production.android.track = "alpha"` (Closed testing), `releaseStatus = "draft"`

### Build the Signed `.aab`

```powershell
cd "e:\PROJECT WORKS\Clients\ecomm\apps\mobile-delivery"
npx.cmd eas-cli@latest build --platform android --profile production
```

### Upload to Play Console Closed Testing

- **First-ever upload to Google Play** must be done manually in Play Console so the app identity (`com.onehandindia.delivery`) and **Play App Signing** are initialized:
  1. Download the `.aab` from the EAS build page.
  2. Open **Google Play Console → 1HandIndia Delivery → Test and release → Testing → Closed testing**.
  3. Create/select your Closed Testing track (e.g. **Closed testing - Alpha**), enroll in **Play App Signing**, and upload the `.aab`.
- **Subsequent Closed Testing builds** can be uploaded automatically via EAS Submit:
  ```powershell
  npx.cmd eas-cli@latest submit --platform android --profile production --latest
  ```
- **Firebase SHA-256**: Copy the **App signing key certificate SHA-256** from **Play Console → Test and release → Setup → App signing** and add it to the `com.onehandindia.delivery` Android app in Firebase Console.

---

## 3. Store Listing Copy (Ready to Paste)

- **App Name (max 30 chars):** `1HandIndia Delivery`
- **Short Description (max 80 chars):**
  `Delivery partner app for 1HandIndia pickups, route tracking, POD & payouts.`
  *(75 chars)*
- **Full Description (max 4000 chars):**
  ```text
  1HandIndia Delivery is the dedicated operations app for approved 1HandIndia local delivery partners.

  Key Features:
  • Assigned Deliveries & Pickups: View new forward delivery assignments and return pickups, accept or reject tasks, and follow step-by-step workflow guidance.
  • Turn-by-Turn Navigation: Launch Google Maps directions to seller pickup locations and customer drop addresses directly from each order.
  • Doorstep Handover Verification: Verify customer 4-digit handover PINs, capture GPS delivery coordinates, and upload camera or gallery proof-of-delivery photos.
  • Cash on Delivery (COD) Tracking: Record exact COD amounts collected and view your Razorpay Smart Collect Virtual UPI ID for seamless cash handover.
  • Return Pickups & Receipts: Manage customer return pickups, capture pickup proof, and record seller warehouse handover receipts.
  • Partner Wallet & Payouts: Track delivery earnings, view your wallet ledger, and submit payout requests directly from the app.
  • Profile & Availability: Toggle your live dispatch availability, update your vehicle details, and calibrate your base station GPS and service radius.

  Note: Active access requires an approved 1HandIndia delivery partner account. Apply via 1handindia.com/delivery/register.
  ```
- **Release Notes (`1.0.0`, Closed Testing):**
  ```text
  Initial closed-testing release of 1HandIndia Delivery:
  - Partner sign-in (Email, 2FA, Google SSO) and approval workspace
  - Assigned delivery orders, Google Maps routing, 4-digit handover PIN, and camera/gallery proof upload
  - Exact-amount COD collection and Smart Collect UPI display
  - Return pickup and seller receipt workflows
  - Partner wallet ledger, payout requests, push notifications, and in-app account & privacy controls
  ```
- **Prepared Graphic Assets** (in `apps/mobile-delivery/playstore-assets/`, ignored from EAS build uploads):
  - App Icon (`512×512` PNG): `apps/mobile-delivery/playstore-assets/icon-512x512.png`
  - Feature Graphic (`1024×500` PNG): `apps/mobile-delivery/playstore-assets/feature-graphic-1024x500.png`
  - Phone Screenshots (`2–8` required): Capture clean test-data screenshots from the signed test build (`Dashboard`, `Orders`, `Order Detail / Handover`, `Returns`, `Wallet`, `Profile`).

---

## 4. App Content & Policy Declarations

- **Privacy Policy URL:** `https://1handindia.com/privacy-policy`
- **Account Deletion URL:** `https://1handindia.com/account-deletion` (in-app deletion request available at **Profile → Account & privacy**)
- **Ads:** No, my app does not contain ads
- **Target Audience:** `18 and over` (workforce logistics app; not directed to children)
- **Content Rating:** Complete IARC questionnaire — no user-generated public social feed, no violence, no adult content
- **App Access (Restricted Login):**
  Select *"All or some functionality is restricted"* and provide a dedicated demo `DELIVERY_PARTNER` test account:
  ```text
  Reviewer Instructions:
  1. Open the app and tap "Sign In" using the provided test delivery partner email and password.
  2. On the Home / Orders tab, open an assigned sample order.
  3. Review pickup/drop addresses, tap Accept (if in ASSIGNED state), and test status progression.
  4. On Profile, test availability toggle, Base GPS capture, Account & Privacy, and Sign out.
  Note: Real deliveries require an admin-approved DELIVERY_PARTNER role and assigned orders; the test account above is pre-approved with sample test data containing no real customer PII.
  ```

---

## 5. Data Safety & Permissions Reference

### Permissions Declared (`app.config.js`)
- `ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION` (**while-in-use only**): Used only when the partner taps "Capture Live GPS" on Profile or marks an order `DELIVERED` at the customer doorstep. Background location (`ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION`) and microphone (`RECORD_AUDIO`) are explicitly blocked.
- `CAMERA`: Capture delivery and return proof-of-delivery photos.
- `POST_NOTIFICATIONS`: Alert partners of new order assignments, return pickups, and wallet/COD updates.

### Data Safety Form Summary
- **Data collected & encrypted in transit (HTTPS/TLS):**
  - **Personal info** (Name, Email address, Phone number): Account management, partner verification, delivery coordination.
  - **Location** (Precise location & Approximate location — *while app is in use only*): App functionality (base station radius and doorstep delivery verification).
  - **Photos and videos** (Photos): App functionality (delivery proof & return pickup proof uploads).
  - **App info and performance** (Crash logs, Diagnostics via Sentry): Analytics / App stability monitoring.
  - **Device or other IDs** (Expo / FCM push token, device model/build ID): App functionality & notifications.
- **User deletion support:** Yes (in-app via **Profile → Account & privacy** and web via `https://1handindia.com/account-deletion`).

---

## 6. Closed Testing Track Checklist (Personal vs Organization Play Accounts)

- [ ] Add **Closed testing** tester list (if using a **personal Play developer account created after Nov 2023**, recruit **15–20 testers** so at least **12 remain opted in continuously for 14 full days**).
- [ ] Verify testers opt in via the Play Console Closed Testing opt-in URL and install from Google Play.
- [ ] Monitor **Play Console → Android vitals** and **Sentry** throughout the testing window.
- [ ] Apply for Production access once the Closed Testing period passes cleanly.
