# Server-created Razorpay orders with mandatory signature

The change adds `POST /api/payment/order`, which prices the purchase on the server, creates a Razorpay order and stores it in a new `payment_orders` table. `/api/payment/complete` now requires `orderId` and `signature`. It binds the payment to a stored unused order that matches the link and product, and fulfils it in one transaction. Both checkout callers (`pay.$productId.tsx`, `RazorpayCheckout.tsx`) request an order first. The old order-less path is gone. The changes match the task, and I found no blocking problems.

Watch for: nothing has been verified against real Razorpay (everything was mocked on loopback) (confirmed, from the coder's report); `payment_orders` rows with status `created` are never cleaned up (confirmed); the order throttle trusts `x-forwarded-for` (likely).

**Verdict**: APPROVED

## High-level view

The amount is decided only on the server. `createPaymentOrder` resolves the link, applies the price overrides through `getLinkById`, and converts to paise. The Zod schema accepts only `linkId` and `productId`, so a client amount is never read. Razorpay's order response is checked for id format, amount and INR before it is stored.

Completion checks run in a fixed order: required fields (400), constant-time HMAC of `order_id|payment_id`, then the replay lookup by payment id. After that it checks the stored order (exists, status `created`, linkId/productId match), fetches the payment, and requires the order_id to match, status `captured` (`authorized` only with the env flag), INR, and amount equal to `order.amountPaise`. A single transaction does the conditional `updateMany` (`status='created'` to `paid`, count must be 1), the payment row, the session and the counter increment. The response contract is unchanged.

The webhook is untouched and stays fail-closed. The migration is a single `CREATE TABLE`. No dependencies were added and `.env` is unchanged. The commits are local only. The emoji in `downloads.service.ts` is already a correct U+1F4E6, so no change was needed.

<details>
<summary>Issues (4)</summary>

1. **No real-Razorpay verification** (confirmed, non-blocking) — Before go-live, run one real order and checkout in test mode. Check the live account's auto-capture setting; with manual capture, `RAZORPAY_ACCEPT_AUTHORIZED=true` is needed.
2. **Unpaid orders accumulate** (confirmed, non-blocking) — Abandoned `created` rows stay forever. Add a periodic delete of old `created` rows later; the `(status, createdAt)` index already supports it.
3. **Throttle keyed on `x-forwarded-for`** (likely, non-blocking) — The header is spoofable unless the proxy overwrites it. The limit is also per process and in memory. Make sure nginx sets the header.
4. **Deploy order** (confirmed, informational) — Run `npm run db:migrate` on the VPS before starting the new build, or `/api/payment/order` fails with a missing-table error.

</details>

<details>
<summary>Details</summary>

## Binding a payment to its order

Product reuse is closed off by two checks. The HMAC proves the payment belongs to that order id. The stored order carries linkId, productId and amount, and the complete handler compares them with the purchase resolved from the request. The amount comes from the stored order, not from the client or a fresh price lookup. A price change between order creation and payment therefore cannot cause a mismatch, and the customer pays what the order said. The conditional `updateMany` inside the transaction stops two concurrent completes on one order. The coder's tests cover this: one 200, one 409, one payment row.

The signature check runs before the replay lookup, so unsigned requests never reach the database. A replay with a valid signature, the same payment id and the same email returns the existing session. A different email gets 409, as required.

## Frontend

Both callers call the order endpoint first, show a toast and reset the loading state on failure, and pass `order_id`, server amount, currency and key id to Checkout. The complete call sends `razorpay_order_id` and `razorpay_signature` as `orderId` and `signature`. `RazorpayCheckout` sends only `productId`, and the server resolves it to the same link in both calls, so the stored order matches. It also still posts a client `amount`, which the server ignores.

## Minor notes

If Razorpay order creation succeeds but the DB insert fails, an orphan Razorpay order remains. It is harmless, because it is never fulfilled without a stored row. `razorpay.service.ts` lost its trailing newline. `RAZORPAY_API_BASE` is honoured only for loopback hosts, so it cannot redirect production traffic.

</details>

<details>
<summary>File map</summary>

- `prisma/schema.prisma`, `prisma/migrations/20260102000000_payment_orders/migration.sql`: new PaymentOrder model and table
- `src/server/modules/payments/razorpay.service.ts`: order creation, mandatory signature and order_id checks
- `src/server/modules/payments/payments.service.ts`: `createPaymentOrder`, order-bound `completePayment`
- `src/server/storageApi.ts`: `/api/payment/order` route, throttle, Zod schema
- `src/routes/pay.$productId.tsx`, `src/components/RazorpayCheckout.tsx`: order-first checkout
- `.agents/tasks/db-migration/phase6-e2e.ts`: payment tests with a Razorpay mock

Full diff: `git diff b616abf 3826113`.

</details>
