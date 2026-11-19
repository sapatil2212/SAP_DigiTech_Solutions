# MySQL/Prisma migration of careers, products, payments and downloads

Persistence moves from JSON files to MySQL (`sapwebsitedatabase`) through Prisma 6. Careers, products and price overrides, payment links, packages and download sessions now use repositories. Binary files stay on disk and the DB stores relative names only. `/api/payment/complete` now verifies the payment with Razorpay before it creates a session. An idempotent import script is added (dry-run by default). I reviewed the diff and the phase reports, and read the recorded test results (tsc and build clean, smoke tests 30/30, 37/37 and 56/56, e2e 61/61, import applied three times locally with identical counts). I did not re-run the suites.

Watch for: payment-to-product binding is weak when Razorpay notes lack `link_id` (likely); TLS to the remote DB defaults to accepting invalid certificates (confirmed); the payment-complete success path was never exercised against the real Razorpay API (confirmed); the DB account is shared with 12 other apps (confirmed, pre-existing).

**Verdict**: APPROVED

## High-level view

The migration keeps every route and JSON shape. Row mappers rebuild the old shapes (for example session `expiresAt` as epoch ms, optional fields omitted). All admin routes still return 401 without a session, and the e2e run covers this. Callers were made async, and I found no missing awaits in the reviewed route handlers.

Fulfilment now needs proof of payment. The service checks the payment id format, then optionally the HMAC (constant time), then fetches the payment from Razorpay and checks status, currency and the server-side price in paise. The payment row, session row and link counter increment then commit in one transaction, with a unique `razorpayPaymentId` for idempotency. The weak point is that the HMAC is optional and nothing ties a captured payment to a specific product unless the Razorpay notes carry `link_id`.

Safety rails hold. The DB-name guard covers migrate, import and the guard check. Storage paths are resolved with traversal protection. `.env` is untracked, ignored and unmodified, and the diff contains no database password or host. The source JSON files are not in the diff. The only destructive calls are `deleteMany` by exact ids inside the test scripts.

<details>
<summary>Issues (6)</summary>

1. **Payment not bound to product** (likely, non-blocking) — `verifyPayment` only compares Razorpay `notes.link_id` when the note exists, and the HMAC check runs only if the client sends `orderId` or `signature`. A captured payment of the same amount made for another product could be used once to fetch a different product. Create Razorpay orders server-side and require notes or the signature.
2. **TLS accepts invalid certificates by default** (confirmed, non-blocking) — `withRuntimeParams` defaults to `sslaccept=accept_invalid_certs`, so the connection is encrypted but the server is not authenticated. Install the CA, or restrict the DB host by firewall and set `DATABASE_SSL=verify` when possible.
3. **Payment success path not tested live** (confirmed, non-blocking) — only the injected-fetcher test (Phase 4) covers success. Do one real small captured payment on staging before go-live.
4. **Shared DB account** (confirmed, pre-existing) — a leaked `DATABASE_URL` exposes 12 other databases. The guard only protects this app's scripts. Create a user restricted to `sapwebsitedatabase` and rotate the password (it appeared in the user's chat message).
5. **Upload buffers whole file in memory** (possible, non-blocking) — `storageApi` reads the upload with `file.arrayBuffer()` before `writeFile`. Large ZIPs raise memory use on upload. Check the configured upload size limit.
6. **Webhook processes unsigned payloads outside production** (confirmed, by design) — it fails closed only when `NODE_ENV=production`. Make sure the VPS sets `NODE_ENV=production` and a webhook or key secret. Webhook events only send an email and do not fulfil orders.

</details>

<details>
<summary>Details</summary>

### Razorpay verification before fulfilment

`completePayment` rejects `manual_test` and malformed ids with 400 (`pay_[A-Za-z0-9]{6,40}`). It returns 503 when credentials are missing and 502 when the Razorpay lookup fails. It returns 402 for an unknown, uncaptured or mismatched-amount payment, and 400 for a bad signature. Authorized payments are accepted only with `RAZORPAY_ACCEPT_AUTHORIZED=true`. The amount comes from the server-side link price, not from the client. Comparison uses `timingSafeEqual` after a length check. The Razorpay response body is not logged. Replays return the existing session only for the same customer email (otherwise 409) and increment nothing. A concurrent duplicate hits P2002 and falls into the replay path. The package file is created before the transaction (`ensurePackageFor`). A failed transaction can leave an orphan generated ZIP or package row. That is harmless but untidy.

The gap is binding. The HMAC proves the order and payment belong together only if the client supplies them. Without them, the check rests on the Razorpay lookup, status and amount. See issue 1.

### Transactions and counters

Payment row, session row and `totalPaidCount` increment share one `$transaction` with explicit wait and timeout. Downloads increment session and package counters atomically in one transaction (`{ increment: 1 }`). The e2e run confirms a download is counted exactly once. Application duplicate guard with CV compensation, slug P2002 retry and the pricing-plus-link sync are implemented as the brief requires, according to the phase 2 and 3 reports and tests. I did not trace each line.

### ZIP streaming and path safety

`storageApi` imports `createReadStream` and `Readable` and serves HEAD and GET with a Content-Length that the e2e run checks against the file. Bytes matched by SHA-256. `resolveStoragePath` rejects separators, `..`, NUL and absolute names, and then checks the resolved path against the storage directory. DB values cannot escape the directory. Saved file names are sanitized. Package deletion removes the row first, then the file, and tolerates ENOENT.

### DB-name guard and secrets

`assertAllowedDatabase` requires the URL database and `DB_NAME` (when set) to equal `sapwebsitedatabase`. It is used by `db:migrate`, the import script and `db:guard-check` (6/6 pass). `db:migrate` only runs `prisma migrate deploy`. The URL with credentials is only passed through the child process environment. `.env` is in `.gitignore`, not tracked and not in the diff. A search of the diff for the password and host found nothing. Reports mention table and database names only. The migration SQL contains CREATE TABLE only.

### Remote data side effect

Server start and the first admin payment-link call seeded 8 default payment links into the remote DB. This is documented. The later import upserts by id and overwrites these with JSON values, including `totalPaidCount`.

### Not verified

Emails (SMTP unreachable in tests), Gemini `analyze-jd`, and the live Razorpay success path. A cosmetic mojibake in a console log string in `downloads.service.ts` (`ðŸ“¦`) comes from an encoding slip.

</details>

<details>
<summary>File map</summary>

Full diff: `git diff main...HEAD`.

- `prisma/schema.prisma`, `prisma/migrations/*`: seven models plus payments, init migration (CREATE TABLE only)
- `src/server/database/prisma.ts`, `dbGuard.ts`, `config/env.ts`: singleton, guard, Zod env
- `src/server/modules/careers/*`, `careersStore.ts`, `careersApi.ts`, `src/api/careersFn.ts`: careers on Prisma
- `src/server/modules/products/*`, `payments/paymentLinks.*`: products, overrides and links
- `src/server/modules/downloads/*`, `packages/*`, `storageApi.ts`, `storageManager.ts`: packages, sessions, streaming
- `src/server/modules/payments/payments.service.ts`, `razorpay.service.ts`, `razorpayWebhook.ts`: verification and fail-closed webhook
- `scripts/*`: guarded migrate, guard check, import
- `vite.config.ts`, `src/server.ts`, `package.json`, `package-lock.json`, `.gitignore`: build externals, health route, deps
- `.agents/tasks/db-migration/*`: reports and test scripts

</details>
