# 10. Server-created Razorpay orders with mandatory signature

Branch `feat/mysql-prisma`. Fixes review issue 1 and the "Remaining risks" payment item: a captured payment can no longer be reused for another product or link.

## Design

1. `POST /api/payment/order` (public, Zod-validated `{ linkId?, productId? }`, same identification the pay page and `/api/payment/complete` use). The server resolves the link with `getLinkById` (link price plus pricing overrides), computes paise from it, creates a Razorpay order (`POST {api}/orders`, basic auth, INR, receipt `rcpt_<base36 time>_<12 hex>` = 26 chars, notes `{link_id, product_id}`), stores it in `payment_orders` and returns `{ orderId, amount, currency, keyId }`. Any `amount` in the request body is ignored. Per-IP throttle: 20 requests per 10 minutes (in memory, same style as the careers throttles), 429 with `Retry-After`.
2. `POST /api/payment/complete` now needs `orderId` and `signature` (400 `Razorpay order id and payment signature are required.` when missing). Steps: HMAC-SHA256(`order_id|payment_id`, key secret) with constant-time compare, then the existing replay lookup by payment id (same email returns the existing session, other email 409), then load the stored order (must exist, status `created`, `linkId`/`productId` equal to the purchase being fulfilled), then fetch the payment from Razorpay and require `order_id === orderId`, status `captured` (or `authorized` only with `RAZORPAY_ACCEPT_AUTHORIZED=true`), INR, amount === `order.amountPaise`. One transaction: conditional `updateMany` (`status='created'` → `paid`, `paidAt`, `razorpayPaymentId`; count must be 1, else 409), payment row, session row, `totalPaidCount + 1`. Response contract unchanged. The old order-less verification path is removed.
3. Frontend: `src/routes/pay.$productId.tsx` and `src/components/RazorpayCheckout.tsx` (the only two checkout callers; `RazorpayBuyButton` and `products/$productId.tsx` use the component) call `/api/payment/order` first, then open Checkout with `order_id`, `amount`, `currency` and `key` from the server response. Order failure shows a toast and resets the loading state. The complete call already sent `razorpay_order_id` / `razorpay_signature` as `orderId` / `signature`. The component no longer needs `VITE_RAZORPAY_KEY_ID` (the key id comes from the server).
4. Webhook (`src/server/razorpayWebhook.ts`) left unchanged on purpose: it only sends an email. Marking orders `paid` there would make `/api/payment/complete` reject a customer whose webhook arrived first, so it must not touch `payment_orders`.
5. Item "mojibake emoji in downloads.service.ts": the file already holds a correct U+1F4E6 (UTF-16 `D83D DCE6`) and no other non-ASCII characters. The garbled text only appears in the Windows console. No change made.

`RAZORPAY_API_BASE` (new optional env): honoured only when it is an `http(s)://127.0.0.1` or `localhost` URL, otherwise `https://api.razorpay.com/v1` is used. It exists so the test harness can mock Razorpay on loopback. It cannot redirect real traffic to another host.

## Files changed

- `prisma/schema.prisma` (model `PaymentOrder`, table `payment_orders`)
- `prisma/migrations/20260102000000_payment_orders/migration.sql` (new)
- `src/server/modules/payments/razorpay.service.ts` (`createRazorpayOrder`, `razorpayApiBase`, `isValidOrderId`, `verifyPayment` now requires order and signature)
- `src/server/modules/payments/payments.service.ts` (`createPaymentOrder`, reworked `completePayment`)
- `src/server/storageApi.ts` (`/api/payment/order` route, throttle, Zod schema)
- `src/routes/pay.$productId.tsx`, `src/components/RazorpayCheckout.tsx`
- `.agents/tasks/db-migration/phase6-e2e.ts` (payment section replaced, Razorpay loopback mock added)
- `vite.config.ts`: unchanged, the dev proxy already forwards `/api/payment/`.

## Migration

Name `20260102000000_payment_orders`. Generated with `prisma migrate diff --from-schema-datamodel <previous schema from git HEAD> --to-schema-datamodel prisma/schema.prisma --script` (no shadow DB). Reviewed SQL: one `CREATE TABLE payment_orders` (`razorpayOrderId` VARCHAR(100) PK, `linkId`, `productId`, `amountPaise` INT, `currency` VARCHAR(8) default 'INR', `status` VARCHAR(12) default 'created', `createdAt` DATETIME(3), `paidAt` DATETIME(3) NULL, `razorpayPaymentId` VARCHAR(100) NULL with UNIQUE index, index on `(status, createdAt)`), utf8mb4_unicode_ci. No DROP/ALTER of existing tables. Applied to remote `sapwebsitedatabase` with `npm run db:migrate` (guard passed, `prisma migrate deploy`, "All migrations have been successfully applied").

## Commands run (no secrets printed)

- `npx prisma migrate diff ... --script`
- `npx prisma generate`
- `npx tsc --noEmit` (exit 0)
- `npm run db:migrate` (guard passed for `sapwebsitedatabase`; applied 1 migration)
- `npm run build` (ok)
- `npx tsx .agents/tasks/db-migration/phase6-e2e.ts` against `.output/server/index.mjs` (random loopback port, child process killed at the end) and the remote DB: 90/90 PASS
- `node .output/server/index.mjs` on port 20987, `GET /pay/briefvault`: 200, then process stopped

## Results (all PASS)

| Case | Result |
|---|---|
| Existing suite (admin 401 gates, login, careers CRUD/apply/CV, products, pricing, links, ZIP upload/stream/HEAD, webhook fail-closed, SSR, cleanup) | PASS |
| Order amount equals server price (77700 paise) and ignores client `amount` / `amountPaise` | PASS |
| Razorpay order request: server amount, INR, receipt 26 chars, notes link_id/product_id, Basic auth | PASS |
| Order persisted `created` with link/product/amount; response has public key id only, no secret | PASS |
| Order invalid input 400, malformed JSON 400, per-IP limit 429 after 20 | PASS |
| Complete without signature / without orderId / neither: 400 with clear message | PASS |
| Bad signature 400, HMAC with wrong secret 400, `manual_test` 400 | PASS |
| Valid signature, order never created by server: 400 | PASS |
| Order of link B (same price) used for link A or for product A: 400, order B stays unused | PASS |
| `payment.order_id` differs from signed order 400; amount mismatch 402; currency mismatch 402; not captured 402; unknown payment 402 | PASS |
| All rejections created no payment row and no session | PASS |
| Correctly signed captured payment: 200 with `success, token, portalUrl, downloadUrl, expiresAt, remainingSeconds, customerEmail`; order paid with payment id and `paidAt`; payment, session rows; `totalPaidCount` +1 | PASS |
| Replay same payment + same email returns same session, counter not incremented; different email 409 | PASS |
| Used order with a second payment id: 409, no payment row | PASS |
| Two concurrent completes on one order: one 200, one 409, one payment row | PASS |
| Webhook: unsigned 400, wrong signature 400, valid signature 200 | PASS |
| SSR `/`, `/careers`, `/products`, `/admin-login`, `/pay/briefvault` | 200 |
| Cleanup: zero tagged rows left in `payment_orders`, `payments`, sessions, packages, links; temp storage removed | PASS |

Test rows were tagged `E2E-TEST` / `pay_E2E` / `order_E2E`, removed by exact id (payments 2, orders 3, sessions 2, packages 2, links 3).

## Mode used and still unverified

- Razorpay was mocked on loopback (Orders and Payments APIs) for all tests. The configured Razorpay key is a live key (`rzp_live_...`), so no real order was created: a live-mode order was not an acceptable stand-in for the test-mode order the task allowed.
- Not verified: a real `POST /v1/orders` against Razorpay with the production key; a real browser checkout (Checkout.js opening with `order_id`, the handler returning `razorpay_signature`, and the live-mode payment's `order_id` field); a real captured payment end to end; auto-capture setting on the Razorpay account (with manual capture, status stays `authorized` and `RAZORPAY_ACCEPT_AUTHORIZED=true` is required).
- The throttle is per process and in memory, as for the careers endpoints.
- Orders that are created but never paid stay in `payment_orders` with status `created`. No cleanup job was added.
- Deployment: run `npm run db:migrate` on the VPS before starting the new build, otherwise `/api/payment/order` fails with a table-missing error.

## Independent review outcome
Reviewed in `10-review.md` against `git diff b616abf 3826113`. **Verdict: APPROVED.** There were no blocking findings. The four findings below are non-blocking, and none of them changed the code.
1. No real-Razorpay verification (confirmed). Not addressed in code. This is already listed under "Mode used and still unverified". Before go-live, run one real order and checkout in test mode. Check the account's auto-capture setting. With manual capture, set `RAZORPAY_ACCEPT_AUTHORIZED=true`.
2. Unpaid `created` orders accumulate (confirmed). Deferred. A periodic delete of old `created` rows can be added later, and the `(status, createdAt)` index supports it.
3. Order throttle keyed on `x-forwarded-for` (likely). Deferred. The limit is per process and in memory. Make sure nginx overwrites the header.
4. Deploy order (informational). Run `npm run db:migrate` on the VPS before starting the new build.
