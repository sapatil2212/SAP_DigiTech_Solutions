# Phase 3 report: products, price overrides and payment links on Prisma
Branch `feat/mysql-prisma`. No secrets in this file.

## Files created
- `src\server\modules\payments\paymentLinks.mapper.ts`: row to JSON mappers (`toLink`, `toOverride`; `Decimal` discount returned as a number) and `isPublicLink`.
- `src\server\modules\payments\paymentLinks.repository.ts`: `listAllLinks`, `createLink` (P2002 retry on the random code), `getLinkById` (same lookup priority and override logic as before), `deleteLink`, `incrementPaidCount` (atomic `{ increment: 1 }`), `seedDefaultPaymentLinks` (explicit idempotent upsert, `update: {}`), `ensureSeeded` (once per process, retried after a failure).
- `src\server\modules\products\products.repository.ts`: `listCustomProducts`, `saveCustomProduct` (product upsert plus public storefront link upsert in one `$transaction`), `deleteCustomProduct`, `listOverrides`, `saveOverride`, `deleteOverride`.
- `.agents\tasks\db-migration\phase3-smoke.ts`: smoke test against the built server.

## Files modified
- `src\server\storageManager.ts`: removed all JSON persistence for payment links, custom products and price overrides (474 lines). The `PaymentLink`, `CustomProductDetail` and `ProductPriceOverride` types, `DEFAULT_PRODUCT_PAYMENT_CONFIGS` and `normalizeProductId` stay (used by the repositories and Phase 4 code).
- `src\server\storageApi.ts`: product, pricing and payment-link routes use the repositories with `await`. Routes, JSON shapes and status codes are unchanged.
- `src\server.ts`: fire-and-forget `ensureSeeded()` at module load (startup seeding). Failures are logged by error name only.
- `vite.config.ts`: `/api/pricing` added to the `devApiMiddleware` prefixes.

## Behaviour notes
- Read-side effects are gone. `GET` list/lookups no longer create or update links. Seeding runs at server start and, as a retry, on the first payment-link, pricing-save or link-list request. It creates the 8 default public links when missing and re-syncs public link prices to overrides.
- `saveOverride` writes the override rows (canonical id, raw id and the WhatsApp aliases), syncs matching public links (creating the canonical link if absent) and updates the custom product's `sourceCodeOffer` in one transaction. `deleteOverride` removes the rows and reverts public links to the default config in one transaction.
- Monetary values are `Int` rupees in the DB and numbers in JSON (as in the JSON files). `createLink` rounds `amount` and `originalPrice` to whole rupees and returns 500 with a message for a non-numeric amount (before, a float or `NaN` was written to the JSON file).
- Difference to note: deleting a default public link used to be undone on the next list call. It is now re-created at the next server start (or first seeding retry), and `GET /api/payment-link/:id` still returns a synthesized default link for known products meanwhile.
- Re-saving an existing custom product keeps its original `createdAt` (before, it was replaced by the new save time).
- Payment completion still uses the JSON-based `createDownloadSession` until Phase 4. `incrementPaidCount` is already async and awaited in `/api/payment/complete`.

## Database changes
- No schema or migration changes.
- Data: server start seeded the 8 default public payment links (`briefvault`, `primeinbox`, `greviewpilot`, `bookmytime`, `whatsapp-crm`, `nexaleadai`, `aihospitalerp`, `mediadocks`) into `payment_links` on the remote DB. Prices equal the defaults (no overrides exist). These rows are intended data and remain. The Phase 5 import upserts by id, so the JSON links (including `totalPaidCount`) will overwrite these seeded rows.
- Test rows (`e2e-test-<hex>` product, override and link, `PAY-E2E-*` link) were deleted by exact id; a follow-up count showed 0 left.

## Commands (secrets redacted)
- `npx tsc --noEmit`: no errors.
- `npm run build`: succeeded.
- `npx tsx .agents/tasks/db-migration/phase3-smoke.ts`: spawns `node .output/server/index.mjs` on a random port with `NODE_ENV=production`, throwaway admin credentials in the child env only, a temp `CODE_STORAGE_PATH` (removed afterwards) and an unreachable SMTP host. Remote DB used.

## Results: 37/37 PASS
Admin routes 401 without session; login; 8 default links seeded and unchanged after two further explicit seed runs; link, product and override JSON types (numbers, not strings); public `/api/products` and `/api/pricing`; product create 201, validation 400, upsert keeps one row and one auto link; pricing update returns numeric override (discount 75) and syncs the link price (API and DB) and the product offer; public pricing shows the override; link create 201 with `PAY-E2E-` id, `originalPrice = amount * 3`, numeric `expiresAt`; get by id keeps a custom link's own price; unknown id still synthesized (200); 3 concurrent increments give `totalPaidCount` 3; delete link 200/404, delete override 200 with `success` true then false, delete product 200/404; SSR of `/products` and `/pay/briefvault` returns 200; cleanup left 0 test rows.

## Remaining work
- Phase 4: packages, download sessions, upload, streaming, Razorpay verification, webhook fail-closed.
- Phase 5: import script (JSON links, products, overrides into these tables); Phase 6 e2e; review; final report.
- Not tested: the vite dev middleware for `/api/pricing` (one-line prefix change, build only); alias rows for `whatsapp-crm` overrides (would modify real product data); `bun.lock` unaffected (no dependency changes).
