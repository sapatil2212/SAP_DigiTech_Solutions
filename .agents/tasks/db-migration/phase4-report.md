# Phase 4 report: packages, download sessions, upload, streaming, Razorpay verification
Branch `feat/mysql-prisma`. No secrets in this file.

## Files created
- `src\server\modules\packages\packages.repository.ts`: `listPackages`, `getPackageByToken`, `getLatestPackageForProduct` (same alias matching), `createPackageRow`, `updatePackageSize`, `incrementDownloads` (atomic `{ increment: 1 }`), `deletePackageRow`. Mapper rebuilds `storagePath`, `fileSizeFormatted`, `downloadUrl`, `customerPageUrl` and ISO `uploadedAt`, so JSON shapes are unchanged.
- `src\server\modules\packages\storageFiles.ts`: `resolveStoragePath` (relative plain file name only; rejects separators, `..`, NUL, anything that resolves outside `CODE_STORAGE_PATH`) and `sanitizeFileNamePart`.
- `src\server\modules\downloads\sessions.repository.ts`: `listSessions` (epoch-ms `expiresAt`), `getSession`, `createSessionRow`, `recordDownload` (one `$transaction`, session and package `{ increment: 1 }`), `TX_OPTIONS` (maxWait 10 s, timeout 15 s for the remote DB).
- `src\server\modules\downloads\downloads.service.ts`: `savePackage` (file first, row second, file removed if the insert fails), `deletePackage` (row, then file by resolved path), `ensurePackageFor` (latest package or generated bundle on disk), `createDownloadSession`, `inspectToken` (master package token still gets a 5 minute admin session; missing file is regenerated at its stored relative name).
- `src\server\modules\payments\razorpay.service.ts`: payment verification (see approach below), constant-time compare, HMAC check, Razorpay API fetch with 10 s timeout.
- `src\server\modules\payments\payments.service.ts`: `completePayment` (verify, idempotency, one transaction).
- `.agents\tasks\db-migration\phase4-smoke.ts`: smoke test (56 checks).

## Files modified
- `src\server\storageManager.ts`: removed all JSON persistence for packages and sessions (`listPackages`, `getPackageByToken`, `getLatestPackageForProduct`, `savePackage`, `incrementDownloadCount`, `deletePackage`, `listSessions`, `createDownloadSession`, `inspectToken`, `refreshDownloadSession`, `recordSessionDownload`, manifest/sessions path helpers). Types, `normalizeProductId`, `formatBytes`, `createZipBuffer`, `generateProductZipBundle`, `getStorageDir` stay. `refreshDownloadSession` had no caller (route always returns 403) and was removed.
- `src\server\storageApi.ts`: all package/session routes `await` the repositories; `/api/payment/complete` calls `completePayment`; download route streams (below); upload clamps productId (100), productName (150), version (30), file name (255).
- `src\server\modules\payments\paymentLinks.repository.ts`: `incrementPaidCount` accepts an optional transaction client.
- `src\server\razorpayWebhook.ts`: no secret in production now returns 503 (fail closed). Non-production keeps the warning and processes unsigned payloads.
- `src\server\careersStore.ts`: removed a duplicated `export type { ApplicationStatus };` line that made `tsc` fail (TS2300). Unrelated to the phase, one line.

## Behaviour
- Streaming download: `GET` and `HEAD /api/download/:token`. `stat` for size, `Readable.toWeb(createReadStream(path))` as the body, `Content-Type: application/zip`, `Content-Length`, `Content-Disposition` (ASCII fallback with quotes and control characters replaced, plus `filename*=UTF-8''...`), `Cache-Control` as before. HEAD returns headers only and does not count a download. A GET counts the download (atomic, in a transaction) before streaming. No `readFileSync` remains in `storageApi.ts`. Range is not implemented (optional).
- Binary files stay on disk; DB `storageFileName` is a relative name. Upload names are `<sanitized productId>_<token>_<sanitized original name>` (before, productId was not sanitized, so `../` in it could escape the directory).
- Success response of `/api/payment/complete` is unchanged (`success, token, portalUrl, downloadUrl, expiresAt, remainingSeconds, customerEmail`). On a replay `remainingSeconds` is the real remaining time instead of 300, and emails are not sent again.
- The client `amount` in the request body is no longer trusted. The price comes from the DB (payment link, or product link with price override).
- When `linkId` is given, the fulfilled product is the link's product (a cheap private link can no longer unlock another product by sending a different `productId`).

## Razorpay approach (requirement 8)
Chosen: **Option B, verify the payment by fetching it from the Razorpay API, plus HMAC when the client sends it.**
- Why: both checkout call sites (`pay.$productId.tsx`, `RazorpayCheckout.tsx`) open Checkout without `order_id`, so Razorpay returns no `razorpay_signature` for real payments. Option A (server-created orders) would change both components and add a route. Option B keeps the frontend and the response contract unchanged, and it also checks the amount against the server price, which a signature alone does not.
- Checks, all before any session exists: `RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET` configured (otherwise 503, no fallback to `manual_test`); payment id matches `pay_<alphanumeric>` (400); if `orderId` or `signature` is sent, `HMAC_SHA256(order_id|payment_id, key secret)` must match (constant time, 400); `GET /v1/payments/:id` with Basic auth; returned id equals the requested id; status `captured` (`authorized` only if `RAZORPAY_ACCEPT_AUTHORIZED=true`, off by default); currency `INR`; amount equals the server price in paise; `notes.link_id`, when present, equals the posted `linkId`. Failures return 400/402/409/502/503 with generic messages. Razorpay responses and key material are never logged.
- Idempotency: a minimal `payments` table (already created by the Phase 1 migration, no new migration needed in Phase 4) with `razorpayPaymentId` as primary key. Payment row, download session and `totalPaidCount` increment are written in one transaction. A replay of the same payment id returns the existing session without calling Razorpay and without counting again, but only when the request carries the same customer email (otherwise 409), so a leaked payment id does not hand out someone else's session. Concurrent duplicates hit the primary key (P2002) and resolve to the same session.
- Trade-off: a manual-capture Razorpay account leaves payments `authorized`; set `RAZORPAY_ACCEPT_AUTHORIZED=true` in that case. The amount must equal the current server price; if an admin changes the price between checkout and completion, that purchase is rejected with 402.

## Database changes
- No schema or migration changes (the `payments` table already exists from the Phase 1 migration).
- Data: test rows only (`e2e-test-<hex>` packages, sessions, `PAY-E2E-*` link, `pay_E2E*` payments). All deleted by exact id; the cleanup check counted 0 left in every run. Earlier runs of the smoke test (4 in total) each cleaned up the same way.
- Note: `download_sessions.packageToken` has `ON DELETE CASCADE` (schema from Phase 1), so deleting a package now also deletes its purchase sessions. With JSON, sessions stayed behind as orphans. `payments` rows are kept (no FK), so purchases remain auditable.
- Difference: when no package exists (or its file is missing), the generated bundle gets a new package row and old rows for that product are kept (JSON dropped them from the manifest). The newest wins in `getLatestPackageForProduct`.

## Commands (secrets redacted)
- `npx tsc --noEmit`: no errors.
- `npm run build`: succeeded.
- `npx tsx .agents/tasks/db-migration/phase4-smoke.ts`: spawns `node .output/server/index.mjs` on random ports with `NODE_ENV=production`, throwaway admin credentials and a temp `CODE_STORAGE_PATH` in the child env only; a second instance runs from an empty temp cwd without Razorpay variables (fail-closed checks and webhook with a throwaway webhook secret). Remote DB used, `DATABASE_URL` never printed.

## Results: 56/56 PASS (final run, after the last build)
Admin routes 401; upload (5 MB random file) shape and relative name in disk and DB; traversal attempt through productId and file name stays inside storage; files and sessions list shapes; package-info for session token and master token; HEAD headers with no body and no count; GET bytes identical (SHA-256) and `Content-Length` correct; 4 GETs (3 concurrent) give exactly 4/4 session and package counts; expired session 410; payment/complete rejects missing fields, absent id, `manual_test`, a nonexistent payment (402 from the real Razorpay API), bad signature, signature without order, and creates no session or payment row; 503 without Razorpay keys; webhook 503 without secret in production, 400 unsigned and wrong signature, 200 valid signature; payment service with an injected Razorpay fetcher: amount mismatch, unpaid status, wrong currency, other link, id mismatch, unknown payment, provider failure all rejected without rows; valid payment creates session, payment row and counter 1; replay returns the same session without recount; replay with another email 409; 3 concurrent identical payments give one session, one payment row, counter +1; bad HMAC 400, valid HMAC accepted; fulfilled session downloads; package delete removes row and file, unknown 404; no `readFileSync` in `storageApi.ts`.
- One earlier run showed 3 instead of 4 counted downloads (cold start). I added a longer transaction wait (`TX_OPTIONS`) and the following runs (5 of them) passed. The earlier cause was not captured, so treat the pool or timeout explanation as likely, not proven.
- Expected noise in the run output: Prisma logs the intentional primary key conflict of the concurrency test.

## Remaining work and not verified
- The success path against the real Razorpay API needs a real captured payment; it is covered only through an injected fetcher. The Razorpay API call itself was exercised for the rejection path (nonexistent payment, 402).
- The webhook still only sends the admin email. It does not write a `payments` row (checklist E allowed an audit row; not required by this phase).
- `Access-Control-Allow-Origin: *` on `/api/admin/*` responses is unchanged (checklist D item, left as is because brief item 10 says keep authentication behaviour). Admin routes still require the session cookie.
- Range requests are not supported. Upload still buffers the file in memory (only downloads were required to stream).
- Phase 5 import must convert absolute `storagePath` values to relative `storageFileName` and map manifest, sessions and the `payment_id` values (legacy `manual_test` sessions have no `payments` row).
- Phases 5 and 6, the review and the final report are still to do. `bun.lock` unaffected (no dependency changes).
