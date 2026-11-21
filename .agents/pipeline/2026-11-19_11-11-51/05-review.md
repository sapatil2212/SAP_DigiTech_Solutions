# Review: Super-admin Careers / Jobs management

Admin Careers tab, Gemini JD analysis, public job list and detail pages, and an apply flow that stores CVs under `CODE_STORAGE_PATH` are all implemented to the design. The listed requirements are met.

Watch for: live Gemini extraction was never exercised (only the error path), which the coder disclosed (possible). Other watch items are minor.

**Verdict**: APPROVED

## High-level view

Careers logic is isolated in `careersStore`, `careersApi`, and `geminiJd`. It is hooked once at the top of `handleStorageApi`, so the Vite dev middleware and `src/server.ts` both reach it. `src/server.ts` forwards every request to `handleStorageApi`, and `vite.config.ts` gained the `/api/careers` prefix.

Public endpoints use an allow-list (`toPublicJob`) and filter by published and open. Every `/api/careers/admin/*` route except login returns 401 before any body parsing. Auth is HMAC-signed, fails closed when `ADMIN_PASSWORD` is unset, and has per-IP and global login throttles.

CVs get a generated UUID name, a magic-byte check, an extension and MIME allow-list, a `wx` write, and a path containment check. `careers.tsx` was renamed to `careers.index.tsx`, so the `careers.$jobId` child route is no longer shadowed by a layout without an Outlet. No secrets are in the diff. `.env.example` has empty names only, and Gemini errors log the status only.

<details>
<summary>Issues (3)</summary>

1. **Gemini happy path unverified** (possible) — only the error path was smoke-tested. Run one real JD upload with the key to confirm the model name and response schema.
2. **Throttles keyed on spoofable x-forwarded-for** (confirmed, accepted in the design) — the global login cap mitigates this. Apply limits per IP can be bypassed by header rotation. Put a trusted proxy in front in production.
3. **Pre-existing unauthenticated /api/admin/* routes** (confirmed, out of scope) — only the Careers tab is gated. Mention this in the final report, along with the need to set `ADMIN_PASSWORD`.

</details>

<details>
<summary>Details</summary>

### Requirement check

Drafts are excluded from the public list (`listPublicJobs` filters with `isJobOpen`) and the public detail route returns 404 for non-published jobs. The admin routes are gated in `route()` by `isAdmin` before routing. Applications are read by `GET /api/careers/admin/applications` from `applications.json`, and the coder's smoke test confirmed the CV download and status patch. The CV directory is `join(getStorageDir(), "careers")`, which follows `CODE_STORAGE_PATH`. Design-noted fallback to `./storage/codes` applies when the path is unusable.

### Test evidence

The commit message records `tsc --noEmit` and `npm run build` passing, plus a smoke test of the auth, draft, duplicate, magic-byte, honeypot, traversal and closed-job cases. There are no automated tests for the new modules (possible gap, consistent with the repo's existing practice).

</details>

<details>
<summary>File map</summary>

Full diff: `git diff 66aa9f5..HEAD`. New: `careersApi.ts`, `careersStore.ts`, `geminiJd.ts`, `careersSchemas.ts`, `careersFn.ts`, `CareersManager.tsx`, `ApplyJobModal.tsx`, `careers.$jobId.tsx`. Renamed: `careers.tsx` to `careers.index.tsx`. Edited: `admin.tsx`, `index.tsx`, `emailService.ts`, `storageApi.ts`, `vite.config.ts`, `.env.example`, `routeTree.gen.ts`.

</details>
