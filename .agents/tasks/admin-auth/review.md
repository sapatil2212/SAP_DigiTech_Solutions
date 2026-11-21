# Review: admin-auth (da66e97)

Verdict: APPROVED. No blockers.

Evidence
- ADMIN_PASSWORD no longer appears in tracked code, .env.example or docs. The `SUPER_ADMIN_PASSWORD` strings in src/lib/productData.ts are existing sample text. `.env` is untouched (git status shows only `.agents/` untracked).
- src/server/adminAuth.ts: login uses sha256 plus timingSafeEqual and always runs both comparisons. The token is HMAC-SHA256 with an 8h exp. The cookie is HttpOnly and SameSite=Lax, with Secure over https or in production on a non-local host. Failures are throttled per IP, per email and globally, and return a generic 401 or a 429. It returns 503 when unconfigured. Session, login and logout routes exist. Login and logout run an Origin/Host check.
- src/server/storageApi.ts: a single guard before every handler covers `/api/admin` and `/api/admin/*`, with 401 for no session and 403 for a cross-origin non-GET. `/api/products`, `/api/pricing`, `/api/download`, `/api/package-info`, `/api/payment*`, `/api/payment-link` (GET) and the webhook are outside the guard and stay public. The frontend only calls `/api/admin/*` from admin.tsx.
- src/server/careersApi.ts: all `/api/careers/admin/*` routes, including CV, applicant and JD downloads, pass through `requireAdmin`. Public list, detail and apply are unchanged. The old login and token code is removed.
- /api/auth is wired in vite.config.ts, src/server.ts and handleStorageApi.
- Client: `/admin` beforeLoad calls a server function that reads the cookie and redirects to /admin-login. admin.tsx shows the logged-in email and Logout buttons. A fetch wrapper turns any admin API 401 into a toast and a redirect. The upload XHR handles 401 and is same-origin, so it sends cookies. CareersManager uses same-origin cookies and no bearer tokens. The login redirect parameter is sanitized.
- Recorded verification: tsc and build pass, and the curl smoke tests cover 401, 403, 429, the cookie flags, logout and the SSR 307. The 503 path and browser UI interaction were not exercised. The 503 branch is a simple early return in handleLogin, so that gap is not a blocker.
