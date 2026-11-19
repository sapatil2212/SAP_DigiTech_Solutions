# Final report: JSON to MySQL/Prisma migration

Branch: `feat/mysql-prisma` (local only, not pushed, not merged into `main`). No secrets in this file.

## Status

- E2E (`07-e2e-report.md`): **61 PASS / 0 FAIL** in the final run. The first run was 60/61. The failing check expected `/api/payment-link/:id` to return 404 after a link was deleted. The endpoint also resolves by product id (original behavior), so the test was changed to verify deletion through the DB and the admin list. No application code changed.
- Phase smoke tests: careers 30/30, products and links 37/37, packages and payments 56/56. Guard check 6/6. `npx tsc --noEmit` and `npm run build` pass.
- Independent review (`review.md`, `review.json`): **APPROVED**, with 6 non-blocking findings (see Remaining risks). The reviewer read the recorded results and did not re-run the suites.
- The remote import (`db:import -- --apply`) has **not** been run. The app is migrated and tested against the empty remote DB. Production data moves only when you run the import on the VPS.
- "Complete" applies to what was tested. The items under "Not verified" are open.

## What was done

- Prisma 6.19.3 with MySQL. Schema in `prisma/schema.prisma`. Generator binary targets `native` and `debian-openssl-3.0.x`.
- `src/server/database/prisma.ts`: one PrismaClient singleton (`globalThis`), `connection_limit=5` appended at runtime, `$disconnect` on shutdown.
- `src/server/database/dbGuard.ts`: aborts unless the database name in `DATABASE_URL` (and `DB_NAME`, if set) is exactly `sapwebsitedatabase`. Used by `db:migrate`, `db:import` and `db:guard-check`.
- `src/server/config/env.ts`: Zod-validated env helper. `DATABASE_SSL` accepts `accept_invalid_certs` (default), `verify` or `off`.
- All JSON persistence replaced by repositories under `src/server/modules/*` (careers, products, payments, packages, downloads). API routes, JSON shapes and status codes are preserved. Admin authentication is unchanged (env-based super admin, cookie session).
- CVs and ZIPs stay on VPS disk under `CODE_STORAGE_PATH`. MySQL stores metadata and relative file names. Paths are resolved with traversal protection.
- Transactions and atomic counters: `downloadCount` and `totalPaidCount` use `{ increment: 1 }`. The application duplicate check and insert run in one transaction (MySQL `GET_LOCK`, with CV file cleanup on failure). Slugs retry on P2002. A pricing update and its payment-link sync share one transaction.
- Razorpay: `/api/payment/complete` fetches the payment from the Razorpay API and checks status `captured`, currency INR and the server-side price in paise. When the client sends `orderId` and `signature`, the HMAC is also checked (constant time). The `manual_test` bypass is gone. Payment id is the primary key of a `payments` table, so replays are idempotent. The webhook returns 503 in production when no secret is set.
- ZIP downloads stream (`createReadStream`) with `Content-Length`, `Content-Type` and `Content-Disposition`. HEAD is supported. Range is not.
- Seeding of the 8 default payment links runs at server start, not on read.
- `GET /api/health` runs `SELECT 1`.
- `vite.config.ts` externalizes `@prisma/client` and `.prisma/client` for Nitro. `/api/pricing` was added to the dev middleware.
- Import script `scripts/import-json-to-mysql.ts`: dry-run by default. `--apply` creates a timestamped backup (files over 25 MB and ZIPs are listed, not copied), then upserts in FK order in one transaction. It never modifies the source JSON (SHA-256 checked before and after).
- Not requested and not added: Redis, BullMQ, workers, Docker, argon2 or DB sessions.

## Database tables created (remote `sapwebsitedatabase`)

Migration `20260101000000_init` (CREATE TABLE and two foreign keys only), applied with `prisma migrate deploy`:

| Table | Purpose |
|---|---|
| `jobs` | Careers job posts (unique slug) |
| `applications` | Applications with CV file metadata. `jobId` nullable, `ON DELETE SET NULL` |
| `code_packages` | Uploaded or generated ZIP package metadata |
| `download_sessions` | Download tokens and counts. FK to package, `ON DELETE CASCADE` |
| `payment_links` | Payment links |
| `custom_products` | Custom products |
| `product_price_overrides` | Price overrides |
| `payments` | Added for idempotent payment verification (key `razorpayPaymentId`) |
| `_prisma_migrations` | Prisma bookkeeping |

Rows in the remote DB: the 8 default payment links seeded by the app on first start. All test rows were deleted by exact id (final counts 0). No other database was touched.

## VPS deploy commands

Prerequisite: `.env` on the VPS has `DATABASE_URL` and `DB_NAME` for `sapwebsitedatabase`, `CODE_STORAGE_PATH`, `NODE_ENV=production`, the SUPER_ADMIN variables, the `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` values, and SMTP settings. Back up `CODE_STORAGE_PATH` first.

```
git fetch && git checkout feat/mysql-prisma   # or merge to main first, per your process
git pull
npm ci
npx prisma generate            # builds the Linux engine on the VPS (npm ci also runs it via postinstall)
npm run db:migrate             # guarded prisma migrate deploy; a no-op if already applied
npm run db:import              # dry-run: review counts, rejects and missing files
npm run db:import -- --apply   # backup, then idempotent upsert of the JSON data
npm run build
pm2 reload <app-name> --update-env
curl -s http://127.0.0.1:<port>/api/health    # expect {"ok":true,"db":"up"}
```

Notes:
- Run the import before the app takes live traffic. Upserts overwrite DB rows with JSON values, including counters and statuses. A re-run after the app has written to the DB would overwrite those writes.
- The import also overwrites the 8 seeded payment links with the JSON versions (`totalPaidCount` included).
- Use the pm2 process name you already run. The repo has no `ecosystem.config.cjs`.

## Rollback

1. Code: `git checkout main` (or the previous commit), `npm ci`, `npm run build`, `pm2 reload <app-name> --update-env`. The old JSON files were never modified or deleted and remain the source of truth for the old code.
2. Data written to MySQL after cutover (new applications, payments, download counts) is not copied back to JSON. Export anything you need from MySQL before rolling back.
3. Tables: leaving them is harmless. Do not drop tables or reset the DB without an explicit decision. The import backup is in `json-import-backups/<UTC timestamp>/` (or `--backup-dir`) with `BACKUP-MANIFEST.json`. Large ZIPs are not copied, but they are never touched either.

## Remaining risks

- **Shared DB account.** The credentials also grant rights on 12 other apps' databases. The guard only protects this app's scripts. Create a user limited to `sapwebsitedatabase`.
- **Credential rotation.** The DB password was pasted in plain text in the chat. Rotate it and update the VPS `.env`.
- **Firewall.** MySQL is reachable on a public IP and port 3306. Restrict it to the VPS IP.
- **TLS.** The default `DATABASE_SSL=accept_invalid_certs` encrypts the connection but does not authenticate the server. Install the CA and use `verify` when possible, or rely on the firewall.
- **Payment-to-product binding (review finding, likely).** The Razorpay HMAC check runs only if the client sends `orderId` and `signature`. `notes.link_id` is compared only when present. A captured payment of equal amount for another product could be reused once. The durable fix is server-created Razorpay orders with required signature (frontend change, not done).
- **Authorized payments.** Manual-capture accounts need `RAZORPAY_ACCEPT_AUTHORIZED=true`. If an admin changes a price between checkout and completion, that purchase is rejected (402).
- **Webhook outside production** accepts unsigned payloads. Make sure `NODE_ENV=production` on the VPS. The webhook only sends an email and does not fulfil orders or write payment rows.
- **Uploads** are buffered in memory (`arrayBuffer`). Downloads stream. Check the upload size limit.
- **Behavior differences from JSON:** applications of a deleted job show `jobId: ""` with `jobDeleted: true`. Deleting a default payment link is undone at the next server start. Deleting a package also deletes its download sessions (`CASCADE`). Four legacy sessions on this machine point at a missing package, so the import creates a stub package (`fileName "(missing)"`) and their downloads report a missing file.
- Cosmetic: a mojibake emoji in a console log string in `downloads.service.ts`.

## Not verified

- **Real Razorpay success path.** Only rejection paths ran against the live API. The success path is covered by an injected-fetcher test. Make one small real captured payment on staging before go-live.
- **Remote import.** `--apply` was never run on the remote DB. Idempotency was proved on a private throwaway local MySQL 8.4 (3 runs, identical counts), not on the VPS data. Counts were compared, not row values.
- **Emails** (application, purchase, webhook): SMTP was disabled in tests.
- **Gemini `analyze-jd`:** not exercised.
- **Linux engine on the VPS:** the Linux engine file was present in the local build output, but the app was never run on the VPS or on Linux.
- **Dev middleware:** the `/api/pricing` prefix change was checked by build only.
- **Phase 4 smoke:** one early run counted 3 downloads instead of 4. Later runs (5) passed after a longer transaction wait. The root cause was not captured.
- **`bun.lock` was not refreshed.** Bun is not installed on this machine. `package.json` and `package-lock.json` changed (prisma, @prisma/client 6.19.3, zod, tsx). `bun.lock` is out of sync with `package.json`. Run `bun install` on a machine with bun, or let Lovable regenerate it. The npm commands above use `package-lock.json` and are unaffected. The Prisma versions were published more than 24 hours before use, within the `bunfig.toml` age rule.
- **Review scope:** the reviewer did not re-run the suites or trace every line of the careers and pricing code.

## Artifacts

All under `.agents\tasks\db-migration\`: `00-investigation.md`, `01-checklist.md`, `02-brief.md`, `phase0-report.md` to `phase5-report.md`, `07-e2e-report.md`, `review.md`, `review.json`, smoke and e2e scripts.
