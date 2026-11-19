# Phase 0 report: inspection and checklist

## Files created or modified
- Created `.agents\tasks\db-migration\01-checklist.md` (storage function to repository to test mapping, every API route, payment verification recommendation, import checks, e2e list).
- Created `.agents\tasks\db-migration\phase0-report.md` (this file).
- No application source, config, `.env` or JSON data files were changed.

## Database changes made
None. No connection to the remote database was opened in this phase.

## Commands executed (secrets redacted)
- `git branch --show-current` (result: `feat/mysql-prisma`) and `git status --short` (only `.agents/` untracked).
- Read-only file reads and searches (`grep`/`Select-String`) over `src/server`, `src/api`, `src/routes`, `src/components`, `.env` and `.env.example`. For `.env` only variable names matching `RAZORPAY*` were listed; no values were printed.

## Findings
- Storage surface: 6 JSON-backed data areas in `storageManager.ts` (packages, sessions, payment links, custom products, price overrides, plus path helpers) and `careersStore.ts` (jobs, applications). 33 data functions mapped; all callers are in `storageApi.ts`, `careersApi.ts`, `src/api/careersFn.ts`.
- Checkout today: Razorpay `checkout.js` is opened with no `order_id`, so no signature is ever returned. `/api/payment/complete` receives `paymentId`, price from the client, and trusts both.
- Recommended requirement 8 option: fetch the payment from the Razorpay API and verify status, currency and server-side expected amount (Option B), plus HMAC when `orderId` and `signature` are present. Reasoning and implementation notes are in checklist section E.
- Env names present: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `VITE_RAZORPAY_KEY_ID`.
- The repo has no test runner or tests. Verification will be `tsc --noEmit`, `vite build`, a smoke start of the built server, the import script checks, and the Phase 6 e2e script.
- One item to confirm in phase 4: removing `Access-Control-Allow-Origin: *` from `/api/admin/*` is an investigation recommendation but not in the brief; keep it minimal.

## Build and test results
Not run (documentation-only phase).

## Remaining work
Phases 1 to 6 and the final report per the brief. Next: Phase 1 (Prisma foundation, guard, migration, externals, built-server DB query).
