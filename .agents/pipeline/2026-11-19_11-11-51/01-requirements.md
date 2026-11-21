# Requirements: Super-admin managed Careers / Jobs system

## Summary
Replace the hardcoded `jobOpenings` array in `src/routes/careers.tsx` with jobs stored server-side and managed from the super-admin dashboard. Admins create jobs manually or by uploading a JD that Gemini (key from `GEMINI_API_KEY`) parses into editable form fields. Public visitors see published jobs on `/careers`, open a dedicated per-job page, and apply with a CV upload. Applications and CVs are stored under `CODE_STORAGE_PATH` and appear in a new "Careers" section of the admin dashboard.

Verified in code: persistence is JSON files under `getStorageDir()` (`manifest.json`, `sessions.json` in `storageManager.ts`, which reads `CODE_STORAGE_PATH`). `careers.tsx` has a department filter (pills with counts), no text search. `vite.config.ts` `devApiMiddleware` uses an explicit `/api/...` prefix allow-list.

## Assumptions
- A1. Jobs and applications are stored as JSON files (`careers/jobs.json`, `careers/applications.json`) under the storage root, with atomic writes (temp file + rename). CVs go in `careers/cvs/`.
- A2. "Super admin" means the existing JWT admin auth in `storageApi.ts`; no new roles.
- A3. Gemini model defaults to a current fast model, overridable by an optional `GEMINI_MODEL` env var (name only added to `.env.example`). The default must be checked against official docs at implementation time.
- A4. Job detail URL uses a stable id (or slug + id). Slug-only is not required.
- A5. Admin email on new application is optional and silent on failure.
- A6. Seeding the existing hardcoded jobs is optional. If done, it runs once, is idempotent, and never overwrites admin edits or deletions.
- A7. Applicant statuses: `new`, `reviewing`, `shortlisted`, `rejected`, `hired`. Default `new`.
- A8. Expected CTC is required for all applicants. Current CTC is optional.
- A9. DOC/DOCX/PDF text extraction for the JD is delegated to Gemini by sending the file as inline data (PDF, DOCX and TXT are sent natively or as text). The JD upload accepts PDF, DOCX, TXT, with a size cap (assume 5 MB).
- A10. Rate limiting is in-memory, per IP. It resets on restart, which is acceptable.

## Functional Requirements

### Admin dashboard (`admin.tsx` + new `src/components/admin/CareersManager.tsx`)
- F1. New sidebar item "Careers" in `admin.tsx` that renders `CareersManager`. Edits to `admin.tsx` are limited to the import, the nav entry, and the tab render.
- F2. `CareersManager` has two tabs: **Job Listings** and **Applicants**.
- F3. Job Listings: table/list of all jobs (draft and published) showing title, department, location, status, applicant count, updated date. Actions: publish/unpublish, edit, delete (with confirmation), and "Publish New Job".
- F4. Job form fields: title, department, location, job type (Full-time/Part-time/Contract/Internship), work mode (e.g. On-site/Hybrid/Remote), experience required, salary range (optional), short summary, full description, responsibilities[], requirements[], skills[], benefits[], openings count, application deadline (optional). Buttons: "Publish" and "Save as draft". The same form is used for edit.
- F5. AI assist: optional JD upload (PDF, DOCX, TXT) calls the admin analysis endpoint. The response pre-fills the form. Every field stays editable. Loading state is shown during analysis. Failure shows an error toast and leaves the form usable.
- F6. Applicants tab: table of all applications with job title, applicant name, email, phone, location, experience, current company/role, notice period, CTC, status, submitted date. Filters: by job (and by status). A detail view shows all fields including cover note and links. A "View/Download CV" action fetches the CV through the admin-authenticated endpoint. The admin can change an applicant's status.
- F7. Deleting a job does not delete its applications silently. Assumption: applications remain, and the job title is snapshotted on each application so the Applicants table still shows it. The job filter can show "(deleted job)".

### Server (`src/server/`; new module e.g. `careersStore.ts`, routes in `storageApi.ts`)
- F8. Public endpoints (no auth): `GET /api/careers/jobs` (published, not-expired-for-listing as defined in F15) and `GET /api/careers/jobs/:id` (published only; otherwise 404 or a "closed" response). Responses exclude internal fields.
- F9. `POST /api/careers/apply` (multipart/form-data): validates fields and CV, stores the CV, appends the application, returns success with an application id. Rejects if the job is not published or is past its deadline.
- F10. Admin endpoints (JWT required, 401 otherwise): list all jobs, create, update, delete, publish/unpublish, `POST` JD analysis, list applicants (filterable by job id), download CV, update applicant status.
- F11. JD analysis: send the uploaded file to Gemini REST (`generateContent`) with a JSON response schema. Key is read only through the existing server env helper. Validate and sanitize the output server-side (types, enums, length caps, array limits, date format). Out-of-enum job types become empty/unset and are not trusted. Return a normalized object. Return a clear error (4xx/5xx with message) on missing key, timeout, API error, or unparseable output. Never log the key or the full document.
- F12. Anti-spam on apply: hidden honeypot field (silently accept-and-discard or reject without revealing why), per-IP rate limit (assume 5 applications per hour, 20 per day), and duplicate guard (same email + same job within 24h rejected).
- F13. Optional admin notification email on new application using the existing `emailService.ts`/nodemailer config. No-op and silent if not configured or on failure. It must not fail the application.
- F14. `vite.config.ts` `devApiMiddleware` includes the new prefix (`/api/careers`) so the endpoints work in dev, including multipart bodies. Production routing via `src/server.ts` must also reach the handlers.

### Public pages
- F15. `/careers`: fetches jobs from the API. Shows loading, empty ("no openings" with the existing visual style) and error (with retry) states. Keeps the department filter pills with counts (derived from fetched jobs), existing layout and motion animations. Each card links to the job detail route. Jobs past their deadline are hidden from the list.
- F16. New route `src/routes/careers.$jobId.tsx`: shows title, meta chips (department, location, type, work mode, experience, salary if present, openings), summary, description, responsibilities, requirements, skills, benefits, deadline, and an "Apply Now" button. Uses `Nav`/`Footer` from `src/routes/index.tsx`, brand colors, `motion/react`, lucide icons. Per-job SEO `head` meta (title, description, og tags) from loader data where feasible.
- F17. Not-found/closed/expired/unpublished jobs show a friendly state with a link back to `/careers`. Apply is disabled or hidden.
- F18. Apply form (modal or inline) using react-hook-form + zod. Required: full name, email, phone, current location, total experience, current company/role, notice period, expected CTC, CV file (PDF/DOC/DOCX, max 5 MB). Optional: current CTC, LinkedIn/portfolio URL (validated as URL), cover note (length cap). Includes the hidden honeypot field. Shows field errors, submitting state, success confirmation, and server error messages (toast via sonner).
- F19. `routeTree.gen.ts` is regenerated by the TanStack router plugin, not hand-edited.

### Persistence and files
- F20. Atomic JSON writes and serialized read-modify-write (in-process lock/queue) so concurrent applications do not lose data. Missing or corrupt files are handled (see error handling in design).
- F21. CV storage: validate extension (.pdf/.doc/.docx) AND declared MIME AND magic bytes where feasible (PDF `%PDF`, DOCX zip `PK`, DOC OLE `D0CF11E0`). Max 5 MB. Stored filename is server-generated (uuid + extension). The original filename is sanitized and kept only as metadata. No user-controlled path segments. Resolved path is checked to be inside the CV directory.
- F22. CVs are never served statically or listed publicly. The download endpoint requires admin auth and looks up by application id, not by filename.
- F23. Optional idempotent migration of the current hardcoded jobs as published jobs (see A6). Uses a fixed seed marker so it runs once.

## Non-Functional Requirements
- N1. Secrets: `GEMINI_API_KEY` and others are never printed, logged, committed, hard-coded, or sent to the client. Only variable names go in `.env.example` (e.g. `GEMINI_MODEL`).
- N2. Output escaping: job and applicant text is rendered as React text (no `dangerouslySetInnerHTML`). Admin-supplied job text is plain text.
- N3. Gemini call has a timeout (assume 60 s) and a request-size cap.
- N4. Public job responses are small and cacheable-safe (no applicant data).
- N5. Follows existing conventions: Tailwind v4, shadcn components, brand orange `#FF6B00` / navy `#1B2240`, sonner toasts, TypeScript strictness as in the repo.
- N6. Does not change unrelated code. No git history rewrites. Branch builds after the change.

## Acceptance Criteria
1. The admin sidebar shows a "Careers" item that opens a view with "Job Listings" and "Applicants" tabs.
2. `GET /api/careers/jobs` returns only published jobs. A draft job never appears in the list or via `GET /api/careers/jobs/:id` (returns 404/closed).
3. Every admin careers endpoint (jobs CRUD, publish toggle, analyze, applicants list, CV download, status update) returns 401 without a valid admin JWT.
4. An admin can create a job manually, save it as draft, then publish it, and it appears on `/careers` without a code change or redeploy.
5. Unpublishing or deleting a job removes it from `/careers`, and its detail URL shows the friendly closed/not-found state with Apply unavailable.
6. Uploading a valid PDF/DOCX/TXT JD to the analyze endpoint returns the structured fields and pre-fills the form. All fields remain editable before Publish/Save draft. (If Gemini cannot be exercised during verification, this is stated explicitly and the endpoint is verified for its error path and schema validation.)
7. A missing `GEMINI_API_KEY`, a Gemini error, a timeout, or malformed output yields an error toast and a usable empty/manual form. It never causes a crash.
8. Analyze rejects files with disallowed type or over the size limit with a 4xx and a clear message.
9. Gemini output is validated server-side: unknown job types, wrong types, oversize strings, and oversize arrays are normalized or dropped, and the response always matches the form's shape.
10. `/careers` shows loading, empty, and error states, and keeps department filtering and existing animations. The hardcoded array is removed.
11. Each job card on `/careers` links to `/careers/<jobId>`, which renders all job fields and per-job `<title>`/description meta.
12. Submitting the apply form with any required field missing, an invalid email/phone/URL, or no CV shows client-side errors and does not send a request. The server rejects the same cases with 400 and field messages.
13. A valid application with a PDF/DOC/DOCX CV (≤5 MB) returns success, shows a confirmation, writes the CV to `<CODE_STORAGE_PATH>/careers/cvs/` under a generated name, and appears in `GET` admin applicants (filterable by job) immediately.
14. A CV with a wrong extension, a mismatched MIME or magic bytes, over 5 MB, or a path-traversal filename (e.g. `../../x.pdf`) is rejected or safely renamed, and nothing is written outside the CV directory.
15. The CV download endpoint returns the file only with admin auth, and no public URL exposes CV files or directory listings.
16. A filled honeypot field is not stored as an application. Exceeding the per-IP rate limit returns 429. A same-email/same-job duplicate within 24h is rejected.
17. Applying to an unpublished, deleted, or past-deadline job is rejected by the server (not only hidden in the UI).
18. Applicant status changes made in the admin persist and show after reload.
19. Two simultaneous applications both persist (no lost update).
20. The new `/api/careers` prefix works through the dev server (`vite.config.ts`) at `http://localhost:8081`.
21. With email unconfigured, applying still succeeds. No secrets appear in logs, responses, or committed files.
22. `npx tsc --noEmit` and `npm run build` pass, and lint passes on touched files. `routeTree.gen.ts` includes the new route via plugin regeneration.

## Out of Scope
- Applicant-facing accounts, application tracking pages, or confirmation emails to applicants.
- Multiple admin roles/permissions, audit logs.
- Moving to a database, or cloud/object storage for CVs.
- Resume parsing/scoring of CVs by AI.
- Rich-text/markdown editing of job descriptions, multi-language jobs, job categories management UI.
- Drag-and-drop job ordering, bulk actions, CSV export of applicants.
- CAPTCHA services, and persistent/distributed rate limiting.
- Automated test suites (beyond trivial ones).
- Changes to other pages, the payment flow, or the rest of the admin dashboard.
