# Implementation checklist: JSON storage to MySQL/Prisma

Branch: `feat/mysql-prisma`. No secrets in this file. The repo has no existing test runner or test files (`package.json` has `build`, `lint`, no `test`). Test IDs below refer to the Phase 6 e2e script (`E2E-xx`, run against the built server) and to the Phase 5 import checks (`IMP-xx`). Phase 1 adds `tsc --noEmit` (`TSC`) and `BUILD` (build plus start of `.output/server/index.mjs`) gates for every phase.

Repository files (all under `src/server/modules/`, using `src/server/database/prisma.ts`):
- `careers/jobs.repository.ts`, `careers/applications.repository.ts`
- `products/products.repository.ts` (custom products + price overrides)
- `payments/paymentLinks.repository.ts`, `payments/payments.repository.ts` (new, requirement 8)
- `packages/packages.repository.ts`, `downloads/sessions.repository.ts`

Pure helpers stay where they are (no DB): `normalizeProductId`, `formatBytes`, `createZipBuffer`, `generateProductZipBundle`, `getStorageDir`, `slugify`, `uniqueSlug`, `isValidSlug`, `todayUtc`, `isJobOpen`, `toPublicJob`, `sanitizeFilename`, `matchesMagic`, `validateCv`, `cvDir`, `cvPath`, `withLock` (removed once unused).

## A. `src/server/careersStore.ts` (phase 2)

| Current function | Today | New home | Change | Test |
|---|---|---|---|---|
| `readJobs` | sync, reads jobs.json, backfills slugs and rewrites file | `jobs.repository.listJobs()` | async; no write on read (slug backfill moves to import, section F) | E2E-C1, IMP-1 |
| `getJob(id)` | sync | `jobs.repository.getJobById` | async | E2E-C2 |
| `getJobBySlug` | sync | `jobs.repository.getJobBySlug` | async | E2E-C2 |
| `listPublicJobs` | sync, filter `isJobOpen` | repo `listPublishedJobs()` + `toPublicJob` | async; `deadline` DATE compared in UTC | E2E-C1 |
| `createJob` | `withLock`, uniqueSlug over all slugs | `jobs.repository.createJob` | `create`, on P2002 retry with next suffix | E2E-C3 (two same-title jobs get `-2`) |
| `updateJob` | `withLock` | `jobs.repository.updateJob` | `update`, null if P2025 | E2E-C4 |
| `deleteJob` | `withLock`, applications keep `jobId` | `jobs.repository.deleteJob` | `delete`; FK `ON DELETE SET NULL`, `jobTitle` kept | E2E-C5 (applicant survives, `jobDeleted: true`) |
| `setJobPublished` | `withLock`, sets `publishedAt` | `jobs.repository.setPublished` | `update` | E2E-C6 |
| `submitApplication` | `withLock`: 24 h duplicate guard, write CV, append | `applications.repository.submitApplication` | `$transaction` (duplicate check on `[jobId,email,createdAt]` then insert); CV written first, deleted if insert fails or duplicate | E2E-C7 (apply, duplicate returns same error as today) |
| `readApplications` | sync | `applications.repository.listApplications({jobId,status})` | async, filters in SQL; `jobId=deleted` means `jobId IS NULL` | E2E-C8 |
| `getApplication` | sync | `applications.repository.getApplication` | async; row maps back to nested `cv{storedName,originalName,mime,size}` | E2E-C9 |
| `updateApplicationStatus` | `withLock` | `applications.repository.updateStatus` | `update` | E2E-C10 |
| per-job application count (inline in `careersApi` admin GET jobs) | loops `readApplications` | `applications.repository.countByJob()` (`groupBy`) | async | E2E-C11 |

Callers to make async: `careersApi.ts` (`route`, `handleApply`, `routeAdmin`), `src/api/careersFn.ts` (`getJob`, `getJobBySlug`, dynamic import), `careersEmails.ts` imports only types and `cvPath` (no change). `server.ts` / `vite.config.ts` need no change for careers.

## B. `src/server/storageManager.ts` data functions

| Function (line) | New home | Phase | Notes | Test |
|---|---|---|---|---|
| `listPackages` (704) | `packages.repository.listPackages` | 4 | `storagePath` and `downloadUrl`/`customerPageUrl` rebuilt in the mapper; DB stores relative `storageFileName` only | E2E-P2 |
| `getPackageByToken` (724) | `packages.repository.getByToken` | 4 | | E2E-P3 |
| `getLatestPackageForProduct` (732) | `packages.repository.getLatestForProduct` | 4 | alias normalization stays; auto-regeneration of missing file stays in service layer | E2E-P4 |
| `savePackage` (758) | `packages.repository.create` + disk write in service | 4 | file written to disk first, row inserted, file removed on failure | E2E-P1 |
| `incrementDownloadCount` (810) | `packages.repository.incrementDownloads` | 4 | `{ increment: 1 }` | E2E-P6 |
| `deletePackage` (823) | `packages.repository.delete` | 4 | removes file by resolved path inside storage dir; sessions cascade | E2E-P7 |
| `listSessions` (846) | `sessions.repository.listSessions` | 4 | `expiresAt` back to epoch ms | E2E-P8 |
| `createDownloadSession` (868) | `sessions.repository.create` + service | 4 | auto-generates ZIP bundle when no package (stays on disk) | E2E-X3 |
| `inspectToken` (965) | `sessions.repository.getByToken` + service | 4 | keeps "master package token gets a 5 min session" behavior (GET with write) | E2E-P5 |
| `refreshDownloadSession` (1037) | `sessions.repository` | 4 | route is always 403; keep export, port only if still referenced | none (route test E2E-X5) |
| `recordSessionDownload` (1074) | `sessions.repository.recordDownload` | 4 | `$transaction` with two `{ increment: 1 }` (session and package) | E2E-P6 |
| `listPaymentLinks` (1124) | `paymentLinks.repository.listAll` | 3 | no more seeding/sync on read; `seedDefaultPaymentLinks()` (upsert, `update: {}`) runs at startup | E2E-L1, IMP-3 |
| `savePaymentLinks` (1198) | removed | 3 | whole-file write replaced by row operations | n/a |
| `createPaymentLink` (1206) | `paymentLinks.repository.create` | 3 | | E2E-L2 |
| `getPaymentLinkById` (1251) | `paymentLinks.repository.getById` | 3 | currently also resolves by productId and applies price override; keep in service | E2E-L3 |
| `deletePaymentLink` (1327) | `paymentLinks.repository.delete` | 3 | | E2E-L4 |
| `recordPaymentLinkUsage` (1338) | `paymentLinks.repository.incrementPaid` | 3 | `{ increment: 1 }` | E2E-X4 |
| `getCustomProducts` (1395) | `products.repository.listCustom` | 3 | JSON columns round-trip to the same shape | E2E-L5 |
| `saveCustomProduct` (1409) | `products.repository.saveCustom` | 3 | upsert + auto payment link in one `$transaction` | E2E-L6 |
| `deleteCustomProduct` (1458) | `products.repository.deleteCustom` | 3 | | E2E-L7 |
| `getProductPricingOverrides` (1486) | `products.repository.listOverrides` | 3 | returns record keyed by productId, numbers not Decimal strings | E2E-L8 |
| `saveProductPriceOverride` (1503) | `products.repository.saveOverride` | 3 | override upsert + payment-link price sync in one `$transaction` | E2E-L9 |
| `deleteProductPriceOverride` (1605) | `products.repository.deleteOverride` | 3 | link price reverts to default config, same transaction | E2E-L10 |
| `getStorageDir`, `loadEnvFallback`, `getManifestPath`, `getSessionsPath`, `getPaymentLinksPath` etc. | stay (only `getStorageDir` used by files; JSON path helpers become import-only) | 1/5 | JSON path helpers move into the import script | IMP-1 |

Callers: `storageApi.ts` (only importer of these functions besides `careersStore` importing `getStorageDir`). `razorpayWebhook.ts` does not import storage today (no persistence); phase 4 adds `payments.repository` use there.

## C. API routes

`src/server.ts` order: `/api/razorpay-webhook`, `/api/auth*`, `handleStorageApi` (auth, careers, OPTIONS, `/api/admin/*` gate, storage routes), then SSR. Unchanged. Dev: `vite.config.ts` `devApiMiddleware` prefix list gets `/api/pricing` added (phase 3).

### Careers (`careersApi.ts`, phase 2)

| Route | Repository | Test |
|---|---|---|
| GET `/api/careers/jobs` | jobs `listPublishedJobs` | E2E-C1 |
| GET `/api/careers/jobs/:idOrSlug` | jobs `getJobById`/`getJobBySlug` | E2E-C2 |
| POST `/api/careers/apply` | applications `submitApplication` (+ job lookup) | E2E-C7 |
| GET/POST `/api/careers/admin/jobs` | jobs `listJobs`, `createJob`; applications `countByJob` | E2E-C1b, C3, A401 |
| PUT/DELETE `/api/careers/admin/jobs/:id` | jobs `updateJob`, `deleteJob` | E2E-C4, C5 |
| POST `/api/careers/admin/jobs/:id/publish` | jobs `setPublished` | E2E-C6 |
| POST `/api/careers/admin/analyze-jd` | none (Gemini) | E2E-C12 (401 without session; no Gemini call in tests) |
| GET `/api/careers/admin/applications` | applications `listApplications` + job ids | E2E-C8 |
| PATCH `/api/careers/admin/applications/:id` | applications `updateStatus` | E2E-C10 |
| GET `/api/careers/admin/applications/:id/cv` | applications `getApplication`, CV from disk | E2E-C9 |
| server fn `getPublicJob` (`src/api/careersFn.ts`) | jobs `getJobById`/`getJobBySlug` | E2E-S3 (SSR of `/careers/<slug>`) |

### Storage / payments (`storageApi.ts`)

| Route | Repository | Phase | Test |
|---|---|---|---|
| GET `/api/products`, `/api/admin/products` | products `listCustom`, `listOverrides` | 3 | E2E-L5 |
| POST `/api/admin/products` | products `saveCustom` (+ link) | 3 | E2E-L6 |
| DELETE `/api/admin/products/:id` | products `deleteCustom` | 3 | E2E-L7 |
| GET `/api/pricing`, `/api/admin/pricing` | products `listOverrides` | 3 | E2E-L8 |
| POST `/api/admin/pricing` | products `saveOverride` (+ link sync) | 3 | E2E-L9 |
| DELETE `/api/admin/pricing/:productId` | products `deleteOverride` | 3 | E2E-L10 |
| GET `/api/admin/payment-links` | paymentLinks `listAll` | 3 | E2E-L1 |
| POST `/api/admin/payment-links` | paymentLinks `create` | 3 | E2E-L2 |
| DELETE `/api/admin/payment-links/:id` | paymentLinks `delete` | 3 | E2E-L4 |
| GET `/api/payment-link/:id` | paymentLinks `getById` | 3 | E2E-L3 |
| POST `/api/payment/complete` | payments (verify, idempotent), sessions `create`, paymentLinks `incrementPaid` | 4 | E2E-X1 (bad signature/unknown payment rejected), X2 (valid test payload), X3, X4, X6 (replay same paymentId returns same session, count incremented once) |
| GET `/api/admin/sessions`, `/api/admin/orders` | sessions `listSessions` | 4 | E2E-P8 |
| POST `/api/download-link/refresh` | none (403) | 4 | E2E-X5 |
| POST `/api/admin/upload` | packages `create`, sessions `create` (Admin User, 5 min) | 4 | E2E-P1 |
| GET `/api/admin/files` | packages `listPackages` | 4 | E2E-P2 |
| DELETE `/api/admin/files/:token` | packages `delete` | 4 | E2E-P7 |
| GET `/api/package-info/:token` | sessions/packages `inspectToken` | 4 | E2E-P5 |
| GET `/api/download/:token` (+ HEAD) | sessions `recordDownload`, packages; stream from disk | 4 | E2E-P6 (bytes equal, Content-Length, HEAD) |
| POST/GET `/api/razorpay-webhook` | payments (idempotent audit row); fail closed without secret in production | 4 | E2E-W1 (unsigned rejected), W2 (signed accepted) |
| GET `/api/admin/*` without session | none | 4/6 | E2E-A401 (all admin routes 401) |
| POST `/api/auth/login`, `/logout`, GET `/session` | none (env-based HMAC cookie) | unchanged | E2E-AU1 |
| `contactFn` | none | unchanged | none |

## D. Cross-cutting

- [ ] P1: deps `prisma`, `@prisma/client` (6.x, older than 24 h), `tsx` (dev); scripts `db:generate`, `db:migrate`, `db:import`; `postinstall: prisma generate`; update `package-lock.json` and `bun.lock` if bun exists. Test: BUILD.
- [ ] P1: `prisma/schema.prisma` (7 models + `Payment`), `binaryTargets = ["native","debian-openssl-3.0.x"]`. Test: TSC.
- [ ] P1: `src/server/database/dbGuard.ts` (database name must equal `sapwebsitedatabase`, and `DB_NAME` too when set). Test: IMP-0 (unit run with wrong names aborts).
- [ ] P1: `src/server/database/prisma.ts` singleton on `globalThis`, `connection_limit=5` appended if absent, TLS param handling, `$disconnect` on SIGTERM/SIGINT. Test: BUILD plus `SELECT 1` from built server.
- [ ] P1: `src/server/config/env.ts` (Zod, quote stripping like `emailService.getEnvVar`; do not reuse the quote-less loaders in `storageManager`/`razorpayWebhook` for `DATABASE_URL`).
- [ ] P1: `vite.config.ts` externals for `@prisma/client` and `.prisma/client` (keep `inlineDynamicImports`). Test: list `.output/server/node_modules/.prisma/client`, start built server.
- [ ] P1: migration via `migrate diff --from-empty`, review, `migrate deploy` after guard. Never `migrate dev`/`reset`.
- [ ] P4: `/api/pricing` added to dev prefix list (done in P3).
- [ ] P4: remove `Access-Control-Allow-Origin: *` from `/api/admin/*` responses (investigation observation; brief item 10 says keep auth behavior, so confirm this stays minimal and does not affect same-origin UI).

## E. Payment verification (requirement 8)

### How checkout is called today

- `pay.$productId.tsx` (lines 238-330) and `RazorpayCheckout.tsx` (lines 639-745) both load `https://checkout.razorpay.com/v1/checkout.js` and call `new window.Razorpay(options)` with `key` from `VITE_RAZORPAY_KEY_ID`, `amount: <price> * 100`, `currency: "INR"`, and `notes` (pay page includes `link_id`). **No `order_id` is passed**, so no server-created order exists and Razorpay returns no `razorpay_signature`.
- The success `handler` posts JSON to `/api/payment/complete` with `paymentId` (`razorpay_payment_id`), `orderId` and `signature` (both `undefined` today, so dropped by `JSON.stringify`), `productId`, `productName`, customer name/email/phone/address, `linkId` (pay page), and `amount` (client-computed price in rupees).
- The server currently ignores `orderId`/`signature`, falls back to `paymentId || "manual_test"`, and trusts the client `amount`. Anyone can POST and receive a download link.
- Response contract the UI relies on (must not change): `{ success, token, portalUrl, downloadUrl, expiresAt, remainingSeconds, customerEmail }`.

### Options

| Option | How | UI change | Pros | Cons |
|---|---|---|---|---|
| A. Orders + signature | New `POST /api/payment/order` creates an order via Razorpay Orders API (amount from server price), client passes `order_id`, server verifies HMAC SHA256 of `order_id|payment_id` | Yes: both checkout call sites fetch an order first | Standard documented flow, amount fixed server-side | Changes frontend flow and adds a route; brief says keep contract unchanged |
| B. Fetch payment from Razorpay API | `GET https://api.razorpay.com/v1/payments/:id` with Basic auth (`RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`); require `status` in (`captured`, and `authorized` only if capture is automatic), `currency=INR`, `amount` equal to the server-computed price in paise, and `notes.link_id` consistent when `linkId` is present | None | Works with today's frontend; proves the payment exists and was paid; amount checked against DB price, not client value | Outbound HTTP call per fulfillment; needs live keys to test the success path; if `orderId`+`signature` are present, also verify HMAC as a second check |

### Recommendation: Option B (with optional HMAC when `orderId` and `signature` are present)

Reasons: the frontend does not create orders, so a signature cannot exist for any real payment today, and Option A would change both checkout components. Option B keeps the UI contract, and its check is stronger on amount because the expected amount comes from the DB (payment link / override / default config), not from the request body.

Implementation notes for phase 4:
1. Require `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`; if missing, return 503 in production (fail closed). Never fall back to `"manual_test"`.
2. Idempotency: `Payment` table with unique `razorpayPaymentId`; on replay, return the existing session (or create a new 5 min session for the same payment only if none exists) and do not increment `totalPaidCount` twice. Insert inside a `$transaction` with session creation and counter increment.
3. Constant-time compare (`crypto.timingSafeEqual`) for the optional HMAC and the webhook signature.
4. Reject with 400/402 (no session) on: payment not found, status not paid, amount mismatch, currency mismatch. Do not leak Razorpay error details.
5. Timeout (about 10 s) and no retry loops on the Razorpay call. Never log key secret or full response.
6. Test (E2E): invalid/nonexistent payment id is rejected (Razorpay returns 4xx); a validly signed test payload is only possible for the HMAC branch, so E2E-X2 exercises the HMAC path by sending `orderId`+`signature` signed with the configured secret in the test process. The API-fetch success path needs a real captured payment and is documented as unverified in the final report. A small injectable `fetchPayment` function keeps it unit-testable.
7. Webhook: `razorpayWebhook.ts` line 242 currently processes unsigned payloads when no secret is set. In production (`NODE_ENV=production`), return 503 instead; in development keep warning.

## F. Import (phase 5), `scripts/import-json-to-mysql.ts`

| ID | Check |
|---|---|
| IMP-0 | Guard rejects a wrong DB name or a mismatching `DB_NAME` before any query |
| IMP-1 | Dry-run default: reads all 7 JSON files read-only, prints counts per table, rejects, missing files; writes nothing, creates no backup |
| IMP-2 | `--apply`: creates timestamped backup of JSON/metadata files first (large ZIPs listed, not copied), then upserts in FK order jobs, code_packages, products, overrides, payment_links, applications, download_sessions |
| IMP-3 | Transformations: epoch ms to DateTime, `storagePath` to relative `storageFileName`, deadline to DATE, cv flat columns, slug backfill for jobs without slug (replaces the `readJobs` write-on-read), orphan `jobId` to null, missing package gets stub or latest-by-product (counted) |
| IMP-4 | Second `--apply` gives identical counts (run against local MySQL 8 if available, otherwise documented). Not applied to the remote DB |
| IMP-5 | Source JSON file hashes unchanged after run; no personal data in output |

## G. E2E list (phase 6, built server, remote DB, rows prefixed `E2E-TEST-`, cleaned by exact id)

E2E-S1 `/`, S2 `/careers`, S3 `/careers/<slug>`, S4 `/products`, S5 `/admin-login`, S6 `/admin` redirect; E2E-AU1 login/logout/session; E2E-A401 every `/api/admin/*` and `/api/careers/admin/*` route returns 401 without session; careers C1-C12; products/payment links L1-L10; packages/downloads P1-P8; payment/webhook X1-X6, W1-W2.
