# Phase 2 report: careers module on Prisma

Branch `feat/mysql-prisma`. No secrets in this file.

## Files created
- `src\server\modules\careers\jobs.repository.ts`: list/get by id and slug, public list, create, update, delete, publish. Row-to-JSON mapping keeps the old `Job` shape (optional fields omitted when empty, dates as ISO strings, `deadline` as `YYYY-MM-DD`). Slug uniqueness uses the unique index plus a retry on P2002 (up to 5 attempts, re-reading taken slugs). Published jobs keep their slug on update.
- `src\server\modules\careers\applications.repository.ts`: list with SQL filters, get, status update (P2025 returns null), `countByJob` via `groupBy`, and `submitApplication`.
- `.agents\tasks\db-migration\phase2-smoke.ts`: smoke test run against the built server.

## Files modified
- `src\server\careersStore.ts`: JSON persistence removed (`readJobs`, `readApplications`, `createJob`, `updateJob`, `deleteJob`, `setJobPublished`, `updateApplicationStatus`, `getApplication`, `submitApplication`, `listPublicJobs`, `withLock`, atomic writers, and the read-time slug backfill). Types, pure helpers (`slugify`, `uniqueSlug`, `isJobOpen`, `toPublicJob`) and CV validation and path handling (`cvPath`, traversal-protected) remain. It now also exports the `ApplicationStatus` type.
- `src\server\careersApi.ts`: uses the repositories, awaits every call. Admin jobs list and applications list now filter and sort in SQL.
- `src\api\careersFn.ts`: server fn uses the jobs repository with `await`.

## Behaviour notes
- Application duplicate guard and insert run in one `$transaction`, serialised per (job, email) with a MySQL `GET_LOCK` held on the transaction connection and released in `finally`. The CV is written first (`wx`) under `CODE_STORAGE_PATH\careers\cvs` with a random UUID name; the DB stores only that relative name. The file is deleted on duplicate or on any error.
- Slug backfill on read is gone. DB rows always have a slug (NOT NULL, unique). Backfill of legacy JSON jobs belongs to the Phase 5 import script.
- One contract difference: `ON DELETE SET NULL` clears `jobId` when a job is deleted, so applications of a deleted job now return `jobId: ""` (was the old id) with `jobDeleted: true`. The admin UI only reads `jobDeleted`, so nothing visible changes.
- Routes, status codes and error messages are unchanged.

## Database changes
None to the schema. Test rows only, all prefixed `E2E-TEST-` and removed by exact id; a follow-up count showed 0 leftover jobs and 0 leftover applications.

## Commands (secrets redacted)
- `npx tsc --noEmit`: no errors.
- `npm run build`: succeeded; `.prisma` and `@prisma/client` traced into the output.
- `npx tsx .agents/tasks/db-migration/phase2-smoke.ts`: spawns `node .output/server/index.mjs` on a random port with `NODE_ENV=production`, throwaway admin credentials in the child's env only, `CODE_STORAGE_PATH` set to a temp dir (removed afterwards), and `SMTP_HOST=127.0.0.1 SMTP_PORT=1` so no real mail is sent. The remote DB is used.

## Results: 30/30 PASS
Admin 401 without session; login; job create (201); same-title slug `-2`; 4 concurrent same-title creates all got distinct slugs; draft hidden from public; publish; update keeps slug; public list, by slug and by id; admin list with `applicantCount`; apply 201; duplicate 409 with only one CV left on disk; missing CV 400; applications list shape and filters; status patch; CV download bytes and content type; delete job; second delete 404; applicant survives with `jobDeleted: true` and CV still downloadable; apply to deleted job 409; SSR of `/`, `/careers`, `/careers/<slug>` returns 200; cleanup left no test rows.
The log line `prisma:error ... No record was found for a delete` during cleanup is the expected no-op delete of a job the test already deleted.

## Remaining work
- Phase 3: products, price overrides, payment links (storageManager) and `/api/pricing` dev prefix.
- Phase 4: packages, download sessions, upload, streaming, Razorpay verification, webhook fail-closed.
- Phase 5: import script (includes legacy slug backfill for jobs.json); Phase 6 e2e; review; final report.
- Not tested: the real SMTP path after apply (SMTP deliberately disabled in the test); `analyze-jd` (Gemini).
- `bun.lock` unaffected in this phase (no dependency changes).
