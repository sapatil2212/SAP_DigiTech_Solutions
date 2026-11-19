# Phase 1 report: Prisma foundation

Branch `feat/mysql-prisma`. No secrets appear here. `.env` was not modified.

## Files created
- `prisma/schema.prisma`: 7 models from the report plus `Payment` (see below). Generator `prisma-client-js`, `binaryTargets = ["native","debian-openssl-3.0.x"]`.
- `prisma/migrations/20260101000000_init/migration.sql` and `prisma/migrations/migration_lock.toml` (mysql).
- `src/server/database/dbGuard.ts`: `assertAllowedDatabase` (URL database and `DB_NAME` must equal `sapwebsitedatabase`), `withRuntimeParams` (adds `connection_limit=5` and `sslaccept=accept_invalid_certs` when absent).
- `src/server/database/prisma.ts`: `globalThis` singleton behind a lazy proxy, guard on first use, `$disconnect` on SIGTERM/SIGINT/beforeExit, `disconnectPrisma()`.
- `src/server/config/env.ts`: `getEnvVar` (quote stripping, same behaviour as `emailService.getEnvVar`) and Zod-validated `getServerEnv()` (errors never include values). `DATABASE_SSL` env (`accept_invalid_certs` default, `verify`, `off`) controls TLS handling without touching the user's `.env` values.
- `scripts/db-migrate.ts` (guarded `prisma migrate deploy` only), `scripts/db-guard-check.ts`, `scripts/import-json-to-mysql.ts` (placeholder: guard + dry-run message; `--apply` refuses until Phase 5).

## Files modified
- `package.json`, `package-lock.json`: `prisma@6.19.3`, `@prisma/client@6.19.3` (published 2026-04-01, older than the 24 h bun age rule), `tsx` (dev). Scripts: `postinstall` (`prisma generate`), `db:generate`, `db:migrate`, `db:import`, `db:guard-check`. `bun.lock` not refreshed: bun is not installed here. Run `bun install` once on a machine with bun, or Lovable will regenerate it.
- `vite.config.ts`: `nitro.externals.external` for `@prisma/client`, `.prisma/client`, `@prisma/client/runtime/library`. `inlineDynamicImports` and the rest unchanged.
- `src/server.ts`: added `GET /api/health` (runs `SELECT 1`, returns `{ok,db}` only, 503 on failure). Used to prove the DB works from the built server; useful for monitoring.

## Schema notes and deviations from the report
- Money columns (`amount`, `originalPrice`, `fixedPrice`) are `Int` (whole rupees), so API numbers stay plain JSON numbers. `discountPercentage` is `Decimal(5,2)` (mapper must convert to number).
- `Payment` table added (requirement 8): primary key `razorpayPaymentId` for idempotent purchases and webhook audit. Used from Phase 4.
- `Application.jobId` nullable, `ON DELETE SET NULL`. `DownloadSession.packageToken` FK `ON DELETE CASCADE`.
- Collation comes out as `utf8mb4_unicode_ci` (Prisma default), not the server default `0900_ai_ci`. Both are case-insensitive.

## Database changes made (remote `sapwebsitedatabase` only)
- `npm run db:migrate` (guard passed, then `prisma migrate deploy`) applied `20260101000000_init`.
- Created 8 tables: `jobs`, `applications`, `code_packages`, `download_sessions`, `payment_links`, `custom_products`, `product_price_overrides`, `payments`, plus Prisma's `_prisma_migrations` bookkeeping table. Two foreign keys. No rows inserted, no DROP/reset, no other database touched.
- The reviewed SQL contains only `CREATE TABLE` and two `ALTER TABLE ... ADD CONSTRAINT` statements.

## Commands executed (secrets redacted)
- `npm install prisma@6.19.3 @prisma/client@6.19.3 zod`; `npm install -D tsx`
- `npx prisma generate`
- `npm run db:guard-check`: 6/6 PASS (allowed db, other db, no db, DB_NAME mismatch, prefix trick, `connection_limit` appended)
- `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script --output prisma/migrations/20260101000000_init/migration.sql`
- `npm run db:migrate`: "All migrations have been successfully applied." TLS param was accepted by the server.
- `npx tsc --noEmit`: no errors
- `npm run build`: success (`.output/server/index.mjs` 3.7 MB)
- `node .output/server/index.mjs` with `PORT=38417` (hidden process, stopped afterwards, confirmed gone)

## Build and test results
- `.output/server/node_modules/.prisma/client` contains `index.js`, `schema.prisma`, `libquery_engine-debian-openssl-3.0.x.so.node` and `query_engine-windows.dll.node`; `@prisma` also traced. Externals work with `inlineDynamicImports`.
- Built server: `GET /api/health` returned 200 `{"ok":true,"db":"up"}` (query ran over the remote MySQL connection from the built server). `GET /careers` returned 200.

## Not verified / remaining
- The `.so.node` engine for Linux is present in the build only because it comes from `binaryTargets`; running on the VPS requires `npx prisma generate` there (documented for the final report).
- Table list was not re-queried separately; creation is confirmed by the migrate output.
- `bun.lock` not refreshed (no bun).
- Remaining phases: 2 careers, 3 products/pricing/links, 4 packages/downloads/Razorpay/webhook/streaming, 5 import script, 6 e2e, review, final report.
