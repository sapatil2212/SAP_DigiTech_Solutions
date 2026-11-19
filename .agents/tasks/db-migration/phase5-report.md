# Phase 5 report: JSON to MySQL import script

Branch `feat/mysql-prisma`. No secrets or personal data in this file.

## Files

Modified/created:
- `scripts/import-json-to-mysql.ts`: replaced the Phase 1 placeholder with the full importer.
- `.gitignore`: added `json-import-backups/` (default backup location when the storage dir is inside the repo).
- `package.json`: the `db:import` script (`tsx scripts/import-json-to-mysql.ts`) already existed from Phase 1; no change.
- `.agents\tasks\db-migration\phase5-report.md`: this file.

## Behaviour

- Default is dry-run: guard, read, validate, report. No DB connection, no backup, no writes. `--apply` writes. Options: `--storage <dir>`, `--backup-dir <dir>`.
- DB-name guard runs first (`assertAllowedDatabase`: URL database and `DB_NAME` must be `sapwebsitedatabase`). After connecting, `SELECT DATABASE()` is checked against the guard name, and the tables must exist (otherwise "run db:migrate").
- Source JSON is only read. SHA-256 of the 7 source files is taken before and after the run; any difference fails the run. Corrupt files are reported, never moved aside or rewritten (unlike `careersStore.readJson`).
- Before `--apply` writes anything it copies every file of the storage directory to `<backup-dir>\<UTC timestamp>\` (same relative layout) with a `BACKUP-MANIFEST.json` (SHA-256 per copied file). Files over 25 MB and all `.zip` files are not copied; they are listed by name and size in the console and in the manifest.
- One interactive transaction upserts in FK order: jobs, code_packages, custom_products, product_price_overrides, payment_links, applications, download_sessions. Any failure rolls back everything. Natural keys: job id, package token, product id, productId, link id, application id, session token.
- Transformations: epoch ms to DateTime (`expiresAt`), `storagePath` to relative `storageFileName` (basename), `deadline` to DATE (UTC), flat `cv*` columns, amounts rounded to whole rupees, discount to `Decimal(5,2)`, slug backfill for jobs without a valid unique slug (reuses `slugify`/`uniqueSlug`), orphan `jobId` to NULL (title kept), session whose package is missing is remapped to the latest package of the same normalized product, else a stub package row is created (both counted).
- Rows are validated with Zod (lengths match the schema). Rejects are counted by field path and error code only. Existence of every referenced ZIP and CV file is checked and counted (`zipFileMissingOnDisk`, `cvFileMissingOnDisk`). Stray `*.corrupt-*`/`*.tmp-*` files are skipped and counted.
- Output contains counts, file names of source JSON/ZIP, and the storage path only. Errors print only the error class and Prisma code.
- Re-run semantics: an upsert overwrites the row with the JSON values. Run it before cutover, while JSON is still the source of truth. After the app has written to the DB, a re-run would overwrite those rows (counters, statuses).

## Database changes

- Remote `sapwebsitedatabase`: none in this phase (no `--apply`, and the dry-run never connects).
- Local test database: a private, throwaway MySQL 8.4.0 instance (see below) with a database named `sapwebsitedatabase`, created and discarded within this phase.

## Test approach (idempotency)

A MySQL84 Windows service exists on this machine but its root account needs a password I do not have, so I did not use it. Instead I ran a separate `mysqld` from the same installed binaries with its own data directory in `%TEMP%\sap-import-mysql\data`, port 3391, bound to 127.0.0.1, no service installed, no system change. The database was named `sapwebsitedatabase` so the guard was satisfied normally. The migration SQL (`prisma\migrations\20260101000000_init\migration.sql`) was loaded with the `mysql` client (not Prisma CLI) so nothing could reach the remote database. `DATABASE_URL`, `DATABASE_SSL=off` and `DB_NAME` were set as process env for those commands only; the real `.env` was not read or modified. The private instance was shut down afterwards (shutdown logged as complete).

## Commands (secrets redacted; the real `.env` URL was never used for `--apply`)

```
npx tsc --noEmit                                       # clean
npm run db:import                                      # dry-run against local JSON, real .env (no DB connection)
mysqld --no-defaults --initialize-insecure --datadir=%TEMP%\sap-import-mysql\data
mysqld --no-defaults --datadir=... --port=3391 --bind-address=127.0.0.1 --mysqlx=OFF
mysql -u root -h 127.0.0.1 -P 3391 sapwebsitedatabase < prisma\migrations\20260101000000_init\migration.sql
# env for the next commands: DATABASE_URL=mysql://root@127.0.0.1:3391/sapwebsitedatabase DATABASE_SSL=off DB_NAME=sapwebsitedatabase
npm run db:import -- --apply --backup-dir %TEMP%\sap-import-mysql\backups     # run 1
npm run db:import -- --apply --backup-dir %TEMP%\sap-import-mysql\backups     # run 2
npm run db:import -- --apply --backup-dir %TEMP%\sap-import-mysql\backups     # run 3
DATABASE_URL=.../otherdb npm run db:import -- --apply                           # guard check
DB_NAME=bookmytime npm run db:import                                            # guard check
mysqladmin -u root -h 127.0.0.1 -P 3391 shutdown
```

## Results

Dry-run on the local JSON (storage dir `E:\var\www\storage\sapstorage\codes`, 0 missing files, 0 rejects, 0 source duplicates, 0 stray artifacts, 7 source files unchanged):

| Table | read | valid | to write | notes |
|---|---|---|---|---|
| jobs | 1 | 1 | 1 | slugBackfilled 0 |
| code_packages | 1 | 1 | 2 | 1 stub package added |
| custom_products | 1 | 1 | 1 | |
| product_price_overrides | 5 | 5 | 5 | |
| payment_links | 10 | 10 | 10 | |
| applications | 3 | 3 | 3 | |
| download_sessions | 7 | 7 | 7 | 4 sessions reference a package token missing from the manifest, all pointed at the one stub |

Idempotency against the local MySQL (`--apply`):

| Run | created / updated (every table) | DB row counts |
|---|---|---|
| 1 | all created, 0 updated | jobs 1, code_packages 2, custom_products 1, overrides 5, payment_links 10, applications 3, sessions 7 |
| 2 | 0 created, all updated | identical |
| 3 | 0 created, all updated | identical |

Other checks:
- Backup per `--apply`: 10 files copied, 1 file not copied and listed (a 551.6 MB ZIP). Source JSON hashes unchanged after every run.
- Guard: `DATABASE_URL` pointing at `otherdb` aborts with "DB guard" before any query or backup; `DB_NAME=bookmytime` aborts the same way.
- `npx tsc --noEmit` clean. No `npm run build` was run (the change adds only a script file outside the bundle).

## Remaining work

- Phase 6 end-to-end test against the built server and the remote DB, then review and final report.
- The remote import (`npm run db:import`, then `-- --apply`) is intentionally not run; it is a user/deploy step. Dry-run on the VPS first, since its JSON data differs from this machine's.
- The stub package for the 4 orphan sessions has `fileName "(missing)"` and an empty `storageFileName`; downloads for those sessions will report the package file as missing, as they would with the JSON store.
- Values are not spot-compared row by row between JSON and MySQL (counts and idempotency only).
