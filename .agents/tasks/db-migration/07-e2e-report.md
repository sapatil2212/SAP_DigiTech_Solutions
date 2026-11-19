# Phase 6 report: end-to-end test of the built server against the remote DB
Branch `feat/mysql-prisma`. No secrets in this file.

## Files
- Created: `.agents\tasks\db-migration\phase6-e2e.ts` (e2e script, 61 checks), this report.
- No application source files changed in this phase.

## Method
- `npm run build`, then the script spawns `node .output/server/index.mjs` on a random free port (`NODE_ENV=production`) and kills it at the end (background process, no dev server).
- The child gets throwaway admin credentials, a throwaway `ADMIN_AUTH_SECRET`, a temp `CODE_STORAGE_PATH` and an unreachable SMTP host through its own env only. The real `.env` supplies `DATABASE_URL` and the Razorpay values. The real SUPER_ADMIN credentials are not used or printed.
- The Razorpay key secret is read inside the script only to sign test HMACs and the webhook body. It is never printed.
- Test data is tagged `E2E-TEST-` / `e2e-test-<hex>` and removed at the end by exact ids/tokens. Temp storage dir (CV, ZIP) is removed by exact path.

## Results: 61/61 PASS (final run, after the last build)
| Area | Check | Result |
|---|---|---|
| Auth | 18 admin routes (`/api/admin/*`, `/api/careers/admin/*`, all methods) return 401 without a session | PASS |
| Auth | wrong password 401; login 200 + cookie; session authenticated | PASS |
| Careers admin | create job (201, draft, unique slug), update, publish, list with `applicantCount` | PASS |
| Careers public | draft not public (404); list; detail by slug and by id | PASS |
| Apply | no CV 400; fake PDF rejected 400; valid test PDF 201; duplicate 409 | PASS |
| Applicants | CV on disk, DB holds relative name; list; CV download bytes identical (SHA-256); status PATCH; invalid status 400; `applicantCount` = 1 | PASS |
| Products | create 201, public list, pricing override save + public `/api/pricing`, reset override, delete product | PASS |
| Payment links | create 201, admin list, public info, delete (verified via DB and admin list) | PASS |
| Packages | ZIP upload 200; files list; file on disk with relative name in DB; package-info | PASS |
| Download | HEAD 200 with matching Content-Length and empty body; GET streamed bytes match SHA-256; counted exactly once | PASS |
| Payment | `manual_test` rejected 400; nonexistent payment 402; invalid signature 400; correctly formed HMAC for an unknown payment still 402; no payment row, no new session | PASS |
| Webhook | unsigned 400; wrong signature 400; validly signed (event `e2e.noop`, no email) 200 | PASS |
| SSR | `/`, `/careers`, `/careers/<slug>` (contains job title), `/products`, `/admin-login` return 200 | PASS |
| SSR | `/admin` without session: 307 to `/admin-login`; with session 200 | PASS |
| Cleanup | job delete leaves the application with `jobId` null (SET NULL); package delete removes row and file | PASS |
| Cleanup | zero tagged rows left in jobs, applications, packages, sessions, products, overrides, payments, links; temp storage removed | PASS |

First run was 60/61: the check "delete payment link" expected the public `/api/payment-link/:id` to return 404 after deletion. `getLinkById` also resolves by product id (original behaviour), so the endpoint still answers for the product. The test now verifies deletion through the DB and the admin list. No application code changed.

## Database changes
- No schema or migration changes.
- Test rows created and deleted by exact id: 1 job, 1 application, 1 package, sessions, 1 custom product, 1 price override, 2 payment links, 0 payments. Final queries show 0 rows with the `e2e-test` / `E2E-TEST` tags.
- Not a test row: the first admin payment-link call ran the idempotent default seeding, which created the 8 canonical public storefront links (`briefvault`, `primeinbox`, `greviewpilot`, `bookmytime`, `whatsapp-crm`, `nexaleadai`, `aihospitalerp`, `mediadocks`). They are intentionally kept; `payment_links` holds 8 rows now.
- Observation: creating a custom product and then using the payment-link APIs auto-creates a "Public Storefront" link with the product id as its id. Deleting the product does not delete that link. The first two e2e runs left two such links (`e2e-test-acd7e9`, `e2e-test-0bf6ab`); both were removed by exact id, and the script now removes its own. This is existing link-resolution behaviour, not changed here.

## Commands (secrets redacted)
- `npm run build`: succeeded.
- `npx tsx .agents/tasks/db-migration/phase6-e2e.ts` (3 runs, the last one 61/61 PASS).
- Ad hoc Prisma count/delete scripts with exact ids for the leftover links (temp file removed).

## Not verified / remaining work
- Success path of `/api/payment/complete` against the real Razorpay API requires a real captured payment (the service fetches the payment from Razorpay and checks status, amount and currency). Rejection paths were tested against the real API; the success path is covered only by the Phase 4 injected-fetcher smoke test.
- Confirmation emails (apply, purchase) were not delivered: SMTP is pointed at an unreachable host for the child process, so email sending is not verified here.
- `analyze-jd` (Gemini) was not exercised.
- Independent review and `99-final-report.md` are still to do.
