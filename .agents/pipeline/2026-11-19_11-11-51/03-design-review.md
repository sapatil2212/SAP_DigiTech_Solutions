# Design Review: Super-admin managed Careers / Jobs system

Verdict: **CHANGES_REQUESTED** (0 HIGH, 6 MEDIUM, 7 NIT)

## Findings

### MEDIUM

1. **MEDIUM. Duplicate guard runs outside the lock (Section 6, apply flow).**
   The flow lists "duplicate guard → write CV → append under lock". Two simultaneous submissions with the same email and job both pass the check, because neither has appended yet. This breaks the F12/AC16 guarantee.
   Fix: do the duplicate check, the `applications.json` append, and the CV write inside one `withLock` section. Order: validate CV bytes first (no I/O), then in the lock do duplicate check, write CV (`wx`), append application. On append failure, delete the CV (already specified). Also state that `withLock` must not break on a rejected task, for example `chain = chain.then(() => task()).then(r => r, e => { throw e })` with a separate `chain = run.catch(() => {})` so one failure does not poison later calls.

2. **MEDIUM. Admin login throttle can be bypassed through a spoofed `x-forwarded-for` (Sections 2.1 and 11).**
   The login limit is "5 per 15 min per IP", and the IP comes from `x-forwarded-for`'s first entry. Section 11 admits the header is spoofable. `ADMIN_PASSWORD` is the only protection for applicant PII and CVs. An attacker who rotates the header gets unlimited guesses.
   Fix: add a global limiter on top of the per-IP one, for example at most 20 failed logins per 15 minutes across all IPs, after which login returns 429 for the remainder of the window. Also change the key fallback. Deriving it by an unsalted hash of `ADMIN_PASSWORD` means a captured token allows an offline password guess. Use `ADMIN_AUTH_SECRET` if set, otherwise `crypto.randomBytes(32)` generated once per process. Tokens then die on restart, which is acceptable. Also define the payload (`{exp}` as epoch seconds), reject any token whose `exp` is past, and compare signatures with `timingSafeEqual` after a length check (it throws on unequal lengths).

3. **MEDIUM. The feature cannot be used on delivery, and verification has no way to run (Sections 2.1 and 13).**
   I checked `.env`. It contains `GEMINI_API_KEY` but not `ADMIN_PASSWORD`. The design never edits `.env` and fails closed when the variable is missing. The admin will see a 503 and nothing will work. Section 13 says to verify with curl but gives no way to obtain a token.
   Fix:
   - The login 503 must show a visible message in `CareersManager`: "Set ADMIN_PASSWORD in the server environment and restart".
   - The final report must tell the user to add `ADMIN_PASSWORD`, and optionally `ADMIN_AUTH_SECRET`, to `.env`.
   - Section 13 must say verification starts the server with `ADMIN_PASSWORD` set as a process environment variable (for example `$env:ADMIN_PASSWORD='test-pass'; npm run dev`), not by editing `.env`.

4. **MEDIUM. Public cache header contradicts AC4/AC5 (Section 2.5).**
   `Cache-Control: public, max-age=60` on `GET /api/careers/jobs` means a job that was unpublished or deleted still shows for up to 60 seconds in browsers and any CDN. AC5 says it is removed from `/careers`. The detail page uses a server function (uncached), so the list and detail pages could also disagree.
   Fix: use `Cache-Control: no-store` on public job GETs, or `public, max-age=0, must-revalidate`. Drop the 60 s value.

5. **MEDIUM. Draft schema and the `Job` type conflict (Sections 3 and 4).**
   `Job.jobType` and `Job.workMode` are non-optional enums. `jobDraftSchema` says "other fields default to empty/placeholder enums" without naming a placeholder. Section 5 returns `""` for unmapped enums. `summary` is 10–500 in the strict schema, and nothing says what a draft allows. An implementer has to invent whether a draft stores `"Full-time"` (a false value) or `""`.
   Fix: type `jobType: JobType | ""` and `workMode: WorkMode | ""`. `jobDraftSchema` allows `""` for enums and for every string field (max caps still apply), and requires only `title` 3–150. `jobPublishSchema` requires non-empty enums, minimum lengths, `responsibilities` ≥ 1 and `requirements` ≥ 1. `toPublicJob` only ever returns published jobs, so public types need no `""`.

6. **MEDIUM. The local DOCX extractor has no limits (Section 5).**
   `extractDocxText` is hand-written zip parsing with `zlib.inflateRawSync` and no bounds. A 5 MB upload can expand without limit (zip bomb) and block or crash the server. Method-0 (stored) entries, data descriptors and zip64 are also unspecified.
   Fix: pass `{ maxOutputLength: 10 * 1024 * 1024 }` to `inflateRawSync` and catch the error (map to the 422 message). Read sizes and offsets from the central directory, not local headers. Support method 0 and method 8 only, and return 422 for anything else, including zip64. Stop reading once the extracted text passes 60 000 characters.

### NIT

7. **NIT. `PUT` and `publish` both set status (Section 6).** `jobInputSchema` includes `status`, and the publish endpoint also sets it. State that `PUT` ignores `status` and keeps the stored value, and that only `/publish` changes `status` and `publishedAt`. Editing a published job re-validates with the strict schema.

8. **NIT. `toPublicJob` is described loosely (Section 3).** "All Job fields except status, createdAt, publishedAt internals" does not say whether `slug` and `updatedAt` are sent. Write the list: `id, slug, title, department, location, jobType, workMode, experience, salaryRange, summary, description, responsibilities, requirements, skills, benefits, openings, deadline`. Sort by `publishedAt` on the server only.

9. **NIT. Rate-limit counting is unspecified (Section 6).** State whether every request that reaches the limiter counts, or only accepted ones. Recommended: count every request that passes the `Content-Length` check, including honeypot hits, so bots cannot probe for free.

10. **NIT. Deadline timezone (Section 6).** "Deadline ≥ today UTC" keeps a job open until 05:30 IST the next day. State it explicitly ("deadline day is inclusive, evaluated in UTC") or evaluate in `Asia/Kolkata`.

11. **NIT. Request-size cap on analyze (Section 5 vs N3).** Only apply has a `Content-Length` pre-check. Apply the same check (> 6 MB → 413) before `formData()` on `analyze-jd`.

12. **NIT. Header edits in `admin.tsx` (Section 9.2).** The two header blocks are chains of `{activeTab === "x" && ...}` inside `<h1>` and `<p>`, not ternaries. Add one line to each chain. `navItems` is `as const`, and `NavigationTab` must also gain `"careers"` (already listed).

13. **NIT. Nav highlighting and storage fallback.**
    - `Nav` in `src/routes/index.tsx` (lines 110 and 141) highlights Careers only when `path === "/careers"`. On `/careers/<id>` nothing is highlighted. Change those two comparisons to `path === "/careers" || path.startsWith("/careers/")`. This touches `index.tsx`, so either do it or accept the missing highlight.
    - `getStorageDir()` silently falls back to `./storage/codes` if `CODE_STORAGE_PATH` is unusable. State in the design that CVs would then go to `./storage/codes/careers/cvs`, and log the resolved directory once at startup without secrets.
    - Also replace the "short sync spin" in `writeJsonAtomic` with `Atomics.wait` on a `SharedArrayBuffer` (a busy loop wastes CPU).

## Verified Assumptions

- No admin auth exists. `grep` over `src` finds no `Authorization`, `Bearer`, or JWT code. The only hits are marketing text in `productData.ts` and a template string in `storageManager.ts`. Requirement A2 is wrong, and the design's fix of adding a minimal gate is correct.
- `emailService.ts` has a private `getEnvVar` (line 29): process.env, then `.env` fallback, with quote stripping and SMTP/EMAIL alias mapping. Exporting it is feasible. `storageManager.ts` has a separate `loadEnvFallback` that is also private. `razorpayWebhook.ts` and `src/api/contactFn.ts` each have their own copies.
- `getStorageDir()` reads `CODE_STORAGE_PATH` (process.env, then `.env`) and creates the directory.
- `handleStorageApi` handles `OPTIONS` first, with wildcard CORS and `Allow-Headers: Content-Type`. Placing the careers call before it, as designed, works. Existing `corsHeaders` use `*`.
- `src/server.ts` calls `handleStorageApi` for non-webhook requests, so production reaches careers handlers with no change to `server.ts`.
- `vite.config.ts` `devApiMiddleware` uses an explicit prefix list (no `/api/careers`). It copies all request headers (so `Authorization` passes) and buffers the raw body into a `Request` (so multipart works).
- Existing `careers.tsx` has `createFileRoute("/careers")`, no `<Outlet/>`, and a hardcoded `jobOpenings` array. A `careers.$jobId.tsx` sibling would nest under it, so the rename to `careers.index.tsx` is needed and correct.
- The installed `@tanstack/react-start` (1.168.28) `createServerFn` exposes both `validator` and `inputValidator`, so the `contactFn.ts` pattern compiles either way.
- `react-hook-form` (^7.71.2), `@hookform/resolvers` (^5.2.2), `zod` (3.25.76), `sonner`, `motion`, `lucide-react` are in `package.json`. The `ui/` folder has tabs, table, dialog, select, badge, switch, alert-dialog, skeleton, textarea, input. `Toaster` is mounted in `__root.tsx`. `Nav` and `Footer` are exported from `src/routes/index.tsx`. `.env` is git-ignored. `.env` contains `GEMINI_API_KEY`, and `.env.example` contains `VITE_GEMINI_API_KEY` and `CODE_STORAGE_PATH`.
- `admin.tsx` has `NavigationTab`, an `as const` `navItems` array, and `activeTab ===` blocks as described (see NIT 12).
- Gemini does not reliably accept DOCX as inline data, so local extraction is a reasonable deviation from A9.

## Unverified / Wrong Assumptions

- **Wrong (in the requirements, handled by the design):** A2, "existing JWT admin auth". It does not exist. The design's replacement still needs findings 2 and 3.
- **Unverified:** the default model name `gemini-2.5-flash`, and that the `responseSchema` OpenAPI subset accepts the planned shape. Not checkable offline. The design correctly defers the model name to implementation time, but the build log should record what was confirmed.
- **Unverified:** the dev server and SSR may load `careersStore` as two module instances (the Vite middleware imports `storageApi`, SSR server functions import the store separately). Then the in-memory lock and rate limiters are not shared. Reads are safe because writes are atomic renames, and only the read-only `careersFn` touches the store from SSR. State this constraint: the SSR function must never write.
- **Unverified:** the claim that Nitro serves only the build `public/` directory and never `getStorageDir()`. Plausible and consistent with `src/server.ts`, but check it at implementation time by requesting a stored CV path directly and expecting 404.
- **Unverified:** the claim that the existing page's department pills are hardcoded as `Engineering, Marketing, Healthcare, Sales`. The behavior (pills with counts, from the fixed array) is confirmed, but the design should not depend on the exact list.
