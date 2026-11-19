# DB migration investigation: JSON/file storage to remote MySQL

Scope: read-only. No DB writes, no project edits except this report. No secrets appear here; env values are referred to by variable name. The password in the user's chat message must not be copied into any repo file, commit, or log.

## 1. Summary

1. **The remote MySQL is reachable and usable.** Connecting with the `.env` values (`DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`) succeeds. The server is MySQL **8.0.46 (Ubuntu 24.04)**. `sapwebsitedatabase` exists and is **empty (0 tables)**, so nothing has been created yet.
2. **The account has full rights on `sapwebsitedatabase`** (CREATE, ALTER, INDEX, REFERENCES, DROP, etc.). So `prisma migrate deploy` and `prisma db push` will work.
3. **`prisma migrate dev` will not work as-is.** It needs a shadow database, which means `CREATE DATABASE`. The account has no global privileges (`GRANT USAGE ON *.*`). It only has `ALL PRIVILEGES` on 13 named databases. Use hand-reviewed SQL migrations plus `prisma migrate deploy`, or `prisma migrate diff` to generate the SQL (details in 6.4).
4. **The account is shared with 12 other apps.** It holds `ALL PRIVILEGES` on `aihospitalerp, bookmytime, briefvault, chairevision, chatnexgen, gympilotai, leadgenerationtool, leadgenpilot, mediadocks, nexaleadai, primeinbox, socialmediaautomationtool` as well as `sapwebsitedatabase`. A leaked `DATABASE_URL` from this app exposes all of them. The first recommendation is a dedicated user restricted to `sapwebsitedatabase` (section 7, risk R1).
5. **TLS is available (TLSv1.3) but not used by default.** A plain connection reported no `Ssl_cipher`. A connection with `ssl: { rejectUnauthorized: false }` negotiated TLSv1.3. The server certificate is probably self-signed (`ssl_ca=ca.pem`), so full CA verification needs the CA file. Credentials currently cross the internet in clear text to an IP on the public internet. Add `sslaccept=accept_invalid_certs` (or provide the CA) to `DATABASE_URL`.
6. **Database defaults:** charset `utf8mb4`, collation `utf8mb4_0900_ai_ci` (case- and accent-insensitive). `time_zone` is `SYSTEM`. `sql_mode` is `IGNORE_SPACE, ONLY_FULL_GROUP_BY, STRICT_TRANS_TABLES, NO_ZERO_IN_DATE, NO_ZERO_DATE, ERROR_FOR_DIVISION_BY_ZERO, NO_ENGINE_SUBSTITUTION`. `lower_case_table_names=0`, `max_connections=151` (shared by 13 apps, so keep the Prisma pool small).
7. **The app persists 7 JSON files plus binaries in `CODE_STORAGE_PATH`.** Local data is tiny: 1 job, 3 applications, 7 download sessions, 10 payment links, 1 custom product, 1 package manifest entry, 5 pricing overrides. The only large item is one 578 MB ZIP, which should stay on disk (DB stores metadata only). The 3 CV PDFs total about 320 KB.
8. **Prisma 6 + MySQL 8 is feasible under this stack, with caveats.** Prisma needs a native query-engine `.node` file that Nitro's bundler will not copy automatically. The existing `inlineDynamicImports: true` setting is compatible with externalizing `@prisma/client`, and that is the recommended approach (5.2). No Redis/BullMQ is needed for current behavior (5.3).
9. **Redis/BullMQ is not needed.** There are no background jobs, schedulers or queues. Fire-and-forget emails and in-memory rate limits can stay in-process or move into MySQL tables.

## 2. Connectivity evidence (task 1)

A throwaway script in `$env:TEMP\mysqlprobe` used `mysql2` with a 10 s connect timeout. It only ran `SELECT`, `SHOW` and `information_schema` queries. The script and its `node_modules` were deleted afterwards (verified, path no longer exists). Nothing was written to the project.

| Check | Result |
|---|---|
| Reachable | Yes, no timeout, auth OK |
| Version | 8.0.46-0ubuntu0.24.04.5 |
| Auth plugin default | `caching_sha2_password` (mysql2 and Prisma both support it) |
| TLS | `have_ssl=YES`. Default connection unencrypted. With `ssl` enabled: TLSv1.3 |
| Grants | `USAGE` on `*.*`. `ALL PRIVILEGES` on 13 databases (list in summary item 4, includes `sapwebsitedatabase`) |
| Privileges on `sapwebsitedatabase` | SELECT, INSERT, UPDATE, DELETE, CREATE, DROP, REFERENCES, INDEX, ALTER, CREATE TEMPORARY TABLES, LOCK TABLES, EXECUTE, CREATE VIEW, SHOW VIEW, CREATE ROUTINE, ALTER ROUTINE, EVENT, TRIGGER |
| `CREATE DATABASE` (global) | No, so no Prisma shadow DB |
| Visible databases | the 13 above plus `information_schema`, `performance_schema` |
| Tables in `sapwebsitedatabase` | None (0 rows in `information_schema.TABLES`) |
| DB default charset/collation | `utf8mb4` / `utf8mb4_0900_ai_ci` |
| `time_zone` (global/session) | `SYSTEM` |
| `sql_mode` | see summary item 6 |

The app already has `.env` keys `DATABASE_URL`, `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` set. `DATABASE_URL` is wrapped in double quotes, so a hand-rolled `.env` parser must strip quotes. `emailService.getEnvVar` does; `storageManager.loadEnvFallback` and `razorpayWebhook.loadEnvFallback` do not. Do not reuse those two loaders for the DB URL.

## 3. Data inventory (task 2)

Storage root: `getStorageDir()` in `src/server/storageManager.ts` (`CODE_STORAGE_PATH`, fallback `<cwd>/storage/codes`). It re-reads `.env` from disk on every call. Careers data sits in `<root>/careers` (`careersStore.ts`, `careersDir()`).

### 3.1 Persisted entities

Local counts come from the real `CODE_STORAGE_PATH` directory on this machine. Field names only; no personal data was printed.

| Entity | File | Local count | Fields (as stored) | Read/written by |
|---|---|---|---|---|
| Code package | `manifest.json` | 1 | token, productId, productName, version, fileName, fileSizeBytes, fileSizeFormatted, storageFileName, storagePath (absolute path!), uploadedAt, downloadCount, downloadUrl, customerPageUrl | `savePackage`, `listPackages`, `deletePackage`, `incrementDownloadCount`, `createDownloadSession` (auto-generates ZIP), `inspectToken` |
| Download session (one per purchase) | `sessions.json` | 7 | sessionToken, packageToken, productId, productName, version, customerName, customerEmail, customerPhone, customerAddress, paymentId, amount, createdAt, expiresAt (epoch ms), downloadCount | `createDownloadSession`, `inspectToken` (also creates sessions for master package tokens), `recordSessionDownload`, `listSessions` |
| Payment link | `payment_links.json` | 10 | id, productId, productName, amount, originalPrice, clientName, clientEmail, clientPhone, notes, createdAt, expiresAt (epoch ms or null), active, totalPaidCount, url, isCustom | `listPaymentLinks` (also seeds 8 default storefront links and syncs prices, writing on read), `createPaymentLink`, `getPaymentLinkById`, `deletePaymentLink`, `recordPaymentLinkUsage` |
| Custom product | `custom_products.json` | 1 | id, name, tagline, url, localImg, badge, categoryName, categoryGroup, heroDesc, detailedDesc, techStack[], features[{title,desc,iconName}], whiteLabel[...], sourceCodeOffer{...nested, incl. techStackDetailed[]}, interactiveCapabilities[], faqs[], stats[], createdAt, isCustom | `getCustomProducts`, `saveCustomProduct` (also auto-creates a storefront payment link), `deleteCustomProduct` |
| Price override | `product_pricing.json` | 5 keys (object keyed by productId; includes alias keys `whatsapp`, `whatsappcrm`, `whatsapp-crm`, `chatnexgen`, `briefvault`) | productId, fixedPrice, originalPrice, discountPercentage, updatedAt | `getProductPricingOverrides`, `saveProductPriceOverride`, `deleteProductPriceOverride` |
| Job | `careers/jobs.json` | 1 | id (uuid), slug (unique), title, department, location, jobType, workMode, experience, salaryRange?, summary, description, responsibilities[], requirements[], skills[], benefits[], openings, deadline? (YYYY-MM-DD), status (draft/published), createdAt, updatedAt, publishedAt? | `careersStore` (create/update/delete/setJobPublished, `readJobs` backfills slugs and rewrites the file) |
| Application | `careers/applications.json` | 3 | id, jobId, jobTitle (denormalized), fullName, email, phone, currentLocation, totalExperience, currentCompanyRole, noticePeriod, expectedCtc, currentCtc?, linkedin?, coverNote?, cv{storedName, originalName, mime, size}, status (new/reviewing/shortlisted/rejected/hired), createdAt, updatedAt, ip | `submitApplication` (24 h duplicate guard per job+email), `updateApplicationStatus`, `getApplication` |
| Binary: product ZIPs | `<root>/<productId>_<token>_<name>.zip` and generated `<productId>-v1.0.0-src.zip` | 1 file, about 578 MB (565,000 KB) | n/a | `savePackage`, `generateProductZipBundle` + `createDownloadSession`/`inspectToken` write generated bundles, `/api/download/:token` reads it whole into memory |
| Binary: CVs | `<root>/careers/cvs/<uuid>.(pdf/doc/docx)` | 3 PDFs, about 320 KB | n/a | `submitApplication` (write), `GET /api/careers/admin/applications/:id/cv` (read) |

Notes on the data:
- `applications.json` has **no `jobDeleted` field**; it is computed at read time in `careersApi.routeAdmin`. Applications keep `jobId` even if the job is deleted (an "orphan" filter `jobId=deleted` exists). A DB foreign key with `ON DELETE CASCADE` would silently drop applicants. Use `ON DELETE SET NULL` plus a retained `jobTitle` to keep today's behavior.
- `manifest.json.storagePath` stores an absolute path of the machine that wrote it. `inspectToken` self-heals if the file is missing. When importing from the VPS, store only `storageFileName` (relative) and resolve against `CODE_STORAGE_PATH`.
- `expiresAt` is epoch milliseconds (JS `number`) in sessions and payment links. Needs `BIGINT` or conversion to `DATETIME(3)`.
- `amount`, `fixedPrice`, `originalPrice` are rupees as JS numbers. Use `Decimal(12,2)` or `Int` (all current values are whole rupees; `Int` is simplest and matches current behavior).
- Nothing under `CODE_STORAGE_PATH` is a lock file, queue, or session store.

### 3.2 In-memory state (lost on restart; not persisted)

| State | File/symbol | Behavior |
|---|---|---|
| Admin login throttle | `adminAuth.ts` `failsByIp`, `failsByEmail`, `failsGlobal` | 5 failures per IP, 5 per email, 30 global per 15 min window. Process-local, so multiple PM2 instances multiply the limits |
| Careers apply throttle | `careersApi.ts` `applyHits` | 5 per hour and 20 per day per IP |
| Write serializer | `careersStore.ts` `withLock` | Promise chain. Serializes careers writes inside one process only. `storageManager` writes (sessions, manifest, links) have **no lock at all** and are read-modify-write on whole files (race-prone under concurrent payments) |
| Admin session | `adminAuth.ts` | Stateless HMAC-signed cookie (`sap_admin_session`, 8 h TTL), key from `ADMIN_AUTH_SECRET` or derived from `SUPER_ADMIN_EMAIL`+`SUPER_ADMIN_PASS`. Not stored anywhere. There is no server-side revocation: logout only clears the cookie |
| Server-side module caches | `src/lib/productData.ts` `registerCustomProducts`, `registerPricingOverrides` | Client-side registries populated from `/api/products` |
| SMTP warnings | `careersEmails.ts` `warnedNoSmtp`, `careersStore.ts` `loggedDir` | Log suppression flags only |

### 3.3 Hardcoded vs stored

- **Hardcoded:** the product catalog `productDetails` in `src/lib/productData.ts` (3,878 lines, about 8 default products with features, FAQs, stats, tech stacks, demo credentials, deployment guides, mega menu data). `DEFAULT_PRODUCT_PAYMENT_CONFIGS` (8 products with default price/notes) in `storageManager.ts`. `normalizeProductId` alias map. The generated ZIP bundle template (`generateProductZipBundle`). Email HTML templates (`careersEmails.ts`, `emailService.ts`). The enum lists `JOB_TYPES`, `WORK_MODES`, `APPLICATION_STATUSES` in `src/lib/careersSchemas.ts`.
- **Stored (overlay on hardcoded):** custom products (added through admin), price overrides, payment links, packages, sessions, jobs, applications.
- **Recommendation:** keep `productData.ts` hardcoded for the 8 built-in products (they contain React icon references and large content; moving them is outside "super admin backend storage"). Store only the custom/override rows in MySQL, as today.
- **Admin credentials:** `SUPER_ADMIN_EMAIL`/`SUPER_ADMIN_PASS` are env-only, plain text compared via SHA-256 + `timingSafeEqual`. There is no admin user table. Only add an `AdminUser` table if multiple admins or password hashing (argon2) is wanted; that is a feature change, not a storage move. Flag it as optional.

## 4. API surface (task 3)

Dispatch order in `src/server.ts` `fetch`: `/api/razorpay-webhook` then `/api/auth*` (`handleAuthApi`) then `handleStorageApi` (which re-calls `handleAuthApi`, then `handleCareersApi`, then CORS preflight, then the `/api/admin/*` gate, then storage routes) then TanStack Start SSR. In dev, `vite.config.ts` `devApiMiddleware` forwards the prefixes `/api/products`, `/api/admin/`, `/api/auth`, `/api/careers`, `/api/download/`, `/api/package-info/`, `/api/payment/`, `/api/payment-link/`, `/api/razorpay-webhook` to the same handlers. **`/api/pricing` is NOT in the dev prefix list** (but is served in production). `handleStorageApi` returns `null` for non-matching `/api/*`, so SSR handles it (404).

### 4.1 Public endpoints

| Method + path | Handler | Persistence touched |
|---|---|---|
| GET `/api/careers/jobs` | `careersApi.route` | jobs (published and not past deadline) |
| GET `/api/careers/jobs/:idOrSlug` | same | jobs |
| POST `/api/careers/apply` (multipart: fields + `cv`) | `handleApply` | jobs (read), applications (write), CV file (write), SMTP; per-IP in-memory throttle; honeypot field `website` |
| GET `/api/products` | `storageApi` 1f | custom_products, product_pricing |
| GET `/api/pricing` | 1i | product_pricing |
| GET `/api/payment-link/:id` | 1e | payment_links (read, but `listPaymentLinks` may write on read) |
| POST `/api/payment/complete` | payment completion | **Unauthenticated and does not verify the Razorpay signature** (`signature`, `orderId` are destructured but unused). Writes sessions, payment_links (`totalPaidCount`), may write manifest and generate ZIP; sends 2 emails; returns a 5-minute download token |
| GET `/api/package-info/:token` | 6 | sessions, manifest (and `inspectToken` may create a session for a master package token) |
| GET `/api/download/:token` | 7 | sessions (`downloadCount`), manifest, reads full ZIP into memory with `readFileSync` |
| POST `/api/download-link/refresh` | 2 | always 403 |
| POST/GET `/api/razorpay-webhook` | `razorpayWebhook.ts` | **No persistence**: verifies HMAC (only if a secret is set; otherwise processes unsigned) and sends an alert email |
| POST `/api/auth/login`, `/api/auth/logout`, GET `/api/auth/session` | `adminAuth.ts` | None (stateless cookie) |
| TanStack server fn `submitContactForm` (`src/server/contactFn.ts`, called from `routes/index.tsx`) | `createServerFn` | None (SMTP only) |

### 4.2 Admin-protected endpoints (`requireAdmin`: valid cookie or Bearer token, plus same-origin check on non-GET)

| Method + path | Persistence touched |
|---|---|
| GET `/api/admin/products` (same data as public `/api/products`) | custom_products, product_pricing |
| POST `/api/admin/products` | custom_products (+ auto payment link) |
| DELETE `/api/admin/products/:id` | custom_products |
| GET `/api/admin/pricing`, POST `/api/admin/pricing`, DELETE `/api/admin/pricing/:productId` | product_pricing (POST also updates payment_links via sync) |
| GET `/api/admin/sessions` (alias `/api/admin/orders`) | sessions |
| GET/POST `/api/admin/payment-links`, DELETE `/api/admin/payment-links/:id` | payment_links |
| POST `/api/admin/upload` (multipart ZIP, up to 2 GB) | file in storage dir, manifest, and creates a 5-min "Admin User" session |
| GET `/api/admin/files`, DELETE `/api/admin/files/:token` | manifest (+ file delete) |
| GET/POST `/api/careers/admin/jobs`, PUT/DELETE `/api/careers/admin/jobs/:id`, POST `.../jobs/:id/publish` | jobs |
| POST `/api/careers/admin/analyze-jd` | none (calls Gemini through `geminiJd.analyzeJd`, `GEMINI_API_KEY`, optional `GEMINI_MODEL`) |
| GET `/api/careers/admin/applications` (`jobId`, `status` filters), PATCH `/api/careers/admin/applications/:id`, GET `.../applications/:id/cv` | applications, CV files |

Frontend callers: `src/routes/admin.tsx` (`fetch("/api/admin/...")`, careers admin through the same file and `careers.*` routes), `admin-login.tsx` (`/api/auth/login`), `careers.index.tsx`, `careers.$slug.tsx`, `pay.$productId.tsx`, `download.$token.tsx`. The browser contract (JSON shapes above) must remain unchanged so the UI needs no rewrite.

Observations (pre-existing, outside the migration but relevant to "production ready"):
- `/api/payment/complete` lets any visitor mint a download link for paid source code without proof of payment. Add Razorpay signature verification (`order_id|payment_id` HMAC with `RAZORPAY_KEY_SECRET`) before creating a session, and persist a `Payment` row with a unique `razorpayPaymentId`.
- The Razorpay webhook processes unsigned payloads when no secret is set. Should fail closed in production.
- `corsHeaders` sets `Access-Control-Allow-Origin: *` on admin responses. Cookie is `SameSite=Lax` and non-GET admin calls check same-origin, so risk is limited, but the wildcard should be removed for `/api/admin/*`.
- `GET /api/package-info/:token` can create a session for a master package token (`inspectToken`), turning a GET into a write. Preserve semantics at first, then simplify.
- Large downloads: `readFileSync` of a 578 MB ZIP per request will exhaust memory under load. Replace with a streamed response (`createReadStream` to `Readable.toWeb`). This does not change the DB design but should be done while touching this code.
- Side-effects on read (`listPaymentLinks` seeding/sync writes, `readJobs` slug backfill) must become explicit startup seeding or upserts in the DB version.

## 5. Compatibility notes (task 4)

### 5.1 Package manager
- Both `package-lock.json` (lockfileVersion 3) and `bun.lock` are present; `bunfig.toml` sets `saveTextLockfile = true` and a 24 h `minimumReleaseAge` supply-chain guard. Lovable syncs the project using **bun**, and `package.json` has `engines.node: 22.x`. The user's reference app uses pnpm, but this repo should **not** switch. Keep both lockfiles in sync (`bun add` then `npm install --package-lock-only`, or pick one and tell the user). The new packages (`prisma`, `@prisma/client`, `mysql2` if using the driver adapter) must be older than 24 h per `bunfig.toml` (current releases are fine).
- `package.json` has no `postinstall`. Add `"postinstall": "prisma generate"` (or run it in the build script) so the Prisma client exists after `bun install` on Lovable and on the VPS. The `build` script is `vite build`; the VPS must run `prisma generate` and `prisma migrate deploy` before starting.
- `.output/` exists locally (node-server preset), is git-ignored. `.gitignore` contains `.output` and `.env`. The repo also has `vercel.json` and `.vercel` and `.wrangler`; the preset is picked by `NITRO_PRESET`/`VERCEL` in `vite.config.ts`. **Prisma with a long-lived MySQL pool is not suitable for the Vercel/Cloudflare presets.** Keep the DB layer node-only (the VPS `node-server` preset is the production target the user is using).

### 5.2 Prisma 6 + Nitro 3 / TanStack Start bundling
- Prisma 6 client (`prisma-client-js` generator, library engine) loads a native `libquery_engine-<target>.so.node` at runtime, located relative to the generated client. Nitro's tracer (`nft`) copies `node_modules` dependencies into `.output/server/node_modules` for the `node-server` preset, but with this repo's `rollupConfig.output.inlineDynamicImports = true` the server is a single big chunk (`.output/server/index.mjs` is about 3.7 MB). Inlining is fine for plain JS libraries, but **the engine `.node` file and `schema.prisma` cannot be inlined**. Practical rules:
  1. Add `@prisma/client` and `.prisma/client` to Nitro `externals` (`nitro.externals.external: ["@prisma/client", ".prisma/client"]` or `rollupConfig.external`) so that they stay as `import` statements resolved from `node_modules`, and let Nitro's trace step copy them to `.output/server/node_modules`. Verify after `vite build` by listing `.output/server/node_modules/.prisma/client/`.
  2. Set `binaryTargets = ["native", "debian-openssl-3.0.x"]` in `schema.prisma`. The VPS is likely Ubuntu 22.04/24.04 (the DB host is Ubuntu 24.04) which uses OpenSSL 3. Windows dev uses `native` (`windows`). If the VPS uses Alpine, use `linux-musl-openssl-3.0.x`. Confirm with `openssl version` on the VPS. Known failure: "Prisma Client could not locate the Query Engine for runtime debian-openssl-3.0.x" when the client was generated on another OS without that target (see [Prisma discussion 21508](https://github.com/prisma/prisma/discussions/21508) and [discussion 23048](https://github.com/prisma/orm/discussions/23048)).
  3. Generate the client on the VPS (`prisma generate` in the deploy step) rather than shipping a Windows-generated client.
  4. **Alternative that avoids binaries entirely:** Prisma 6.16+ supports `engineType = "client"` / `previewFeatures = ["queryCompiler", "driverAdapters"]` with `@prisma/adapter-mariadb` (works for MySQL), which removes the Rust engine and works well with bundlers. At Prisma 6.x this is GA from 6.16 for some setups; verify at implementation time. If it works, it removes all binaryTargets risk. Treat as an optional experiment, not the default. The plain library-engine path is the best-documented and the safest choice for the reference app's "Prisma 6 + MySQL 8" stack.
- The Rolldown/`__commonJSMin` workaround comment in `vite.config.ts` shows the bundler is fragile. Any Prisma-related change should be validated by running `vite build` and then `node .output/server/index.mjs` against a real DB (not only `vite dev`).
- Dev: `devApiMiddleware` imports handlers with dynamic `import("./src/server/storageApi")` under the Vite dev server (Vite SSR transform). `@prisma/client` is externalized by Vite SSR by default, so it works. Use a single `PrismaClient` through `globalThis` to survive HMR and avoid exhausting `max_connections=151` shared by 13 apps (`connection_limit=5` in `DATABASE_URL` query string).
- Prisma config location: Prisma 6 reads `DATABASE_URL` from the environment. It loads `.env` itself for CLI commands (migrate, generate). At runtime in the app the code must not rely on that: Nitro does not load `.env` in production, and the repo's own loaders re-read `.env` from `process.cwd()`. On the VPS, `.env` sits next to the server or the PM2 ecosystem must export `DATABASE_URL`. Add `import "dotenv/config"` is unnecessary if PM2 passes env; otherwise use a small loader that reuses `getEnvVar` (it strips quotes).
- Password special characters: in `DATABASE_URL`, `@` in the password must be percent-encoded (the existing value already is). `DB_PASSWORD` is the raw form. Use one source of truth (`DATABASE_URL`) in code and keep `DB_*` only for scripts.

### 5.3 Redis / BullMQ
Not needed. Nothing in the repo runs in the background, on a timer, or from a queue. The only asynchronous work is fire-and-forget SMTP (`sendApplicationEmails`, `sendCustomerDownloadEmail`, `sendAdminPurchaseNotificationEmail`, `sendPaymentNotificationEmail`) via `.catch(...)`. Optional improvements with MySQL only: an `EmailOutbox`/`email_log` table with retry (a cron-less approach: retry on next request), and a MySQL-backed rate limit table for multi-instance deployments. Only add Redis if the user wants multi-instance rate limiting, background retry, or scheduled cleanup of expired sessions. For this app, a simple `DELETE FROM download_sessions WHERE expires_at < now() - interval 30 day` run on startup is enough. Do not introduce Redis, BullMQ, PM2 `worker`/`scheduler` apps or a second Vite config for this task. The user's description of the reference app is a template of tech choices; adopting only the relevant parts (Prisma + MySQL + Zod + nodemailer, already present: Zod 3, nodemailer 9) is the right scope.

### 5.4 Other compatibility points
- Zod is v3 (`^3.24.2`), already used. Keep.
- Node 22.22.3 locally; `engines` says `22.x`. Prisma 6 supports Node 22.
- Passwords: the admin credentials are in env. If adding argon2 (`@node-rs/argon2`, native module with prebuilt binaries), it has the same bundling concern as Prisma and needs externalizing. Only needed if an `AdminUser` table is added; recommended optional.
- Windows dev paths: `CODE_STORAGE_PATH` on the VPS is `/var/www/storage/sapstorage/codes` (from the user's earlier message); do not store absolute paths in DB rows.

## 6. Recommended Prisma schema outline and migration plan (task 5)

### 6.1 Principles
- Name the DB `sapwebsitedatabase`; keep table names snake_case through `@@map`; `utf8mb4` / `utf8mb4_unicode_ci` (or keep server default `utf8mb4_0900_ai_ci`; email uniqueness comparisons will be case-insensitive either way).
- Keep the JSON API contracts unchanged. Map columns to the exact property names the UI uses.
- Keep IDs as already generated: UUID strings for jobs and applications (`@db.Char(36)`), 32-char hex tokens for sessions/packages (`@db.VarChar(64)`), slug-like string IDs for payment links and products (`@db.VarChar(100)`).
- Timestamps: `DateTime(3)` in UTC (`@db.DateTime(3)`). Convert epoch-ms `expiresAt` to `DateTime(3)` at import and back to epoch ms in the API mapper so the UI is unchanged.
- Store large nested product content as `Json` columns (`techStack`, `features`, `whiteLabel`, `sourceCodeOffer`, `interactiveCapabilities`, `faqs`, `stats`); do not normalize them (admin edits whole objects, nothing queries inside).
- Store binary files on disk only (CVs and ZIPs). DB stores the relative filename, size, MIME, and optionally SHA-256.

### 6.2 Models

```prisma
generator client {
  provider      = "prisma-client-js"
  binaryTargets = ["native", "debian-openssl-3.0.x"]
}
datasource db {
  provider = "mysql"
  url      = env("DATABASE_URL")
}

model Job {                     // careers/jobs.json
  id            String   @id @db.Char(36)
  slug          String   @unique @db.VarChar(80)
  title         String   @db.VarChar(150)
  department    String   @db.VarChar(80)
  location      String   @db.VarChar(120)
  jobType       String   @db.VarChar(20)    // '' allowed for drafts; or enum JobType with an extra EMPTY
  workMode      String   @db.VarChar(20)
  experience    String   @db.VarChar(60)
  salaryRange   String?  @db.VarChar(80)
  summary       String   @db.VarChar(500)
  description   String   @db.MediumText
  responsibilities Json
  requirements     Json
  skills           Json
  benefits         Json
  openings      Int      @default(1)
  deadline      DateTime? @db.Date
  status        String   @default("draft") @db.VarChar(12)   // draft | published
  publishedAt   DateTime? @db.DateTime(3)
  createdAt     DateTime @default(now()) @db.DateTime(3)
  updatedAt     DateTime @updatedAt @db.DateTime(3)
  applications  Application[]
  @@index([status, publishedAt])
  @@map("jobs")
}

model Application {             // careers/applications.json
  id                 String  @id @db.Char(36)
  jobId              String? @db.Char(36)     // nullable: keeps applicants when a job is deleted (today's behavior)
  job                Job?    @relation(fields: [jobId], references: [id], onDelete: SetNull)
  jobTitle           String  @db.VarChar(150)
  fullName           String  @db.VarChar(100)
  email              String  @db.VarChar(254)
  phone              String  @db.VarChar(30)
  currentLocation    String  @db.VarChar(100)
  totalExperience    String  @db.VarChar(40)
  currentCompanyRole String  @db.VarChar(150)
  noticePeriod       String  @db.VarChar(40)
  expectedCtc        String  @db.VarChar(40)
  currentCtc         String? @db.VarChar(40)
  linkedin           String? @db.VarChar(300)
  coverNote          String? @db.Text
  cvStoredName       String  @db.VarChar(80)   // <uuid>.pdf, resolved under CODE_STORAGE_PATH/careers/cvs
  cvOriginalName     String  @db.VarChar(120)
  cvMime             String  @db.VarChar(100)
  cvSize             Int
  status             String  @default("new") @db.VarChar(12)
  ip                 String  @db.VarChar(64)
  createdAt          DateTime @default(now()) @db.DateTime(3)
  updatedAt          DateTime @updatedAt @db.DateTime(3)
  @@index([jobId, createdAt])
  @@index([status, createdAt])
  @@index([jobId, email, createdAt])   // 24 h duplicate guard
  @@map("applications")
}

model CodePackage {             // manifest.json
  token             String @id @db.VarChar(64)
  productId         String @db.VarChar(100)
  productName       String @db.VarChar(150)
  version           String @db.VarChar(30)
  fileName          String @db.VarChar(255)
  storageFileName   String @db.VarChar(300)    // relative to CODE_STORAGE_PATH (do NOT store absolute storagePath)
  fileSizeBytes     BigInt
  downloadCount     Int    @default(0)
  uploadedAt        DateTime @db.DateTime(3)
  sessions          DownloadSession[]
  @@index([productId, uploadedAt])
  @@map("code_packages")
}

model DownloadSession {         // sessions.json (purchases)
  sessionToken    String  @id @db.VarChar(64)
  packageToken    String  @db.VarChar(64)
  package         CodePackage @relation(fields: [packageToken], references: [token], onDelete: Cascade)
  productId       String  @db.VarChar(100)
  productName     String  @db.VarChar(150)
  version         String  @db.VarChar(30)
  customerName    String  @db.VarChar(150)
  customerEmail   String  @db.VarChar(254)
  customerPhone   String? @db.VarChar(30)
  customerAddress String? @db.Text
  paymentId       String? @db.VarChar(100)
  amount          Decimal? @db.Decimal(12, 2)
  downloadCount   Int     @default(0)
  createdAt       DateTime @db.DateTime(3)
  expiresAt       DateTime @db.DateTime(3)
  @@index([customerEmail])
  @@index([paymentId])
  @@index([packageToken])
  @@index([createdAt])
  @@map("download_sessions")
}

model PaymentLink {             // payment_links.json
  id             String  @id @db.VarChar(100)
  productId      String  @db.VarChar(100)
  productName    String  @db.VarChar(150)
  amount         Decimal @db.Decimal(12, 2)
  originalPrice  Decimal @db.Decimal(12, 2)
  clientName     String? @db.VarChar(150)
  clientEmail    String? @db.VarChar(254)
  clientPhone    String? @db.VarChar(30)
  notes          String? @db.Text
  createdAt      DateTime @db.DateTime(3)
  expiresAt      DateTime? @db.DateTime(3)
  active         Boolean @default(true)
  totalPaidCount Int     @default(0)
  url            String  @db.VarChar(255)
  isCustom       Boolean @default(false)
  @@index([productId])
  @@map("payment_links")
}

model CustomProduct {           // custom_products.json
  id                   String @id @db.VarChar(100)
  name                 String @db.VarChar(150)
  tagline              String @db.VarChar(300)
  url                  String @db.VarChar(300)
  localImg             String @db.VarChar(300)
  badge                String @db.VarChar(60)
  categoryName         String @db.VarChar(100)
  categoryGroup        String @db.VarChar(40)
  heroDesc             String @db.Text
  detailedDesc         String @db.MediumText
  techStack            Json
  features             Json
  whiteLabel           Json
  sourceCodeOffer      Json
  interactiveCapabilities Json
  faqs                 Json
  stats                Json
  createdAt            DateTime @default(now()) @db.DateTime(3)
  updatedAt            DateTime @updatedAt @db.DateTime(3)
  @@map("custom_products")
}

model ProductPriceOverride {    // product_pricing.json
  productId          String   @id @db.VarChar(100)
  fixedPrice         Decimal  @db.Decimal(12, 2)
  originalPrice      Decimal  @db.Decimal(12, 2)
  discountPercentage Decimal  @db.Decimal(5, 2)
  updatedAt          DateTime @db.DateTime(3)
  @@map("product_price_overrides")
}
```

Optional (recommended for "production ready"; separate small step so it does not block the migration):
- `Payment` (razorpayPaymentId unique, orderId, amount, status, rawEvent Json, createdAt): written by `/api/payment/complete` (after signature verification) and the webhook, so purchases are idempotent and auditable.
- `AdminAuditLog` (action, entity, entityId, adminEmail, ip, createdAt): written by admin routes.
- `LoginAttempt` (ip, email, createdAt, index on both): replaces the in-memory login throttle for multiple instances.
- `EmailLog` (to, subject, kind, status, error, createdAt).
- `AdminUser` + `AdminSession` (argon2 hash, session token hash, expiry): only if the user wants DB-backed sessions as in the reference app. This changes login behavior (env credentials today). Decide with the user before building.

### 6.3 Code structure (matching the reference layout)
- `prisma/schema.prisma`, `prisma/migrations/<timestamp>_init/migration.sql`, `prisma/migrations/migration_lock.toml`.
- `src/server/database/prisma.ts`: singleton `PrismaClient` (`globalThis`), `connection_limit` through URL, graceful `$disconnect` on SIGTERM.
- `src/server/modules/{careers,products,payments,downloads,packages}/*.repository.ts` replacing the storage functions one-to-one, keeping the same function names or adapting `careersStore.ts`/`storageManager.ts` into thin async wrappers. **All of these functions are currently synchronous (`readFileSync`) and callers use them synchronously** (`storageApi.ts`, `careersApi.ts`). Moving to Prisma makes every call async, so each call site must add `await`. The change touches the whole of `storageApi.ts` (about 650 lines) and `careersApi.ts`. This is the main code effort.
- `src/server/api/v1`: the user's reference app has a single `/api/v1` router. In this app, existing public URLs (`/api/careers/*`, `/api/admin/*`, `/api/payment/*`, `/api/download/*`, `/api/package-info/*`, `/api/razorpay-webhook`) are used by the front end, the Razorpay dashboard and email links already sent to customers. **Keep all existing paths working.** If a `/api/v1` router is wanted, add it as an alias layer (same handlers mounted under both prefixes) rather than moving routes. Also keep the dev middleware prefix list in `vite.config.ts` in sync with any new prefix (`/api/v1`, `/api/pricing`).
- `src/server/config/env.ts`: Zod-validated env (`DATABASE_URL` required, `SUPER_ADMIN_*`, `CODE_STORAGE_PATH`, etc.) failing fast at startup. Reuse `getEnvVar` quote stripping.
- Logging with pino is optional; the repo uses `console.*` today. Do not add unless requested.

### 6.4 Migrations workflow given the privilege limits
- `prisma migrate dev` fails (no shadow DB). Options, in order of preference:
  1. Generate SQL without a shadow DB: `prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > prisma/migrations/<ts>_init/migration.sql`, review it, commit it, then apply with `prisma migrate deploy` (this only needs rights on `sapwebsitedatabase`). `migrate diff` against an empty source needs no shadow DB.
  2. Use a local MySQL 8 (Docker or installed) as the dev shadow/dev DB with a separate `DATABASE_URL` for development (also the safest way to test the import script and avoid touching the shared server during development). The reference app does the same with `gympilot_test` and a guard that blocks any other database name. Add a similar guard to the test setup.
  3. Ask the host admin to grant `CREATE` on `sapwebsitedatabase_shadow` and set `shadowDatabaseUrl`. Not recommended: another database on a shared server.
- Never run `prisma migrate reset`, `db push --force-reset`, or `migrate dev` against the remote URL: with a shared account, a mistaken `DATABASE_URL` pointing at `bookmytime` and a reset would wipe another application. Add a guard in the migrate/import scripts that aborts unless `DB_NAME === "sapwebsitedatabase"` and the URL path equals it.
- Baselining: the DB is empty, so a plain `migrate deploy` of `init` is correct. `_prisma_migrations` is created automatically in `sapwebsitedatabase`.

### 6.5 JSON-to-MySQL import plan (idempotent, VPS live data)
Script: `scripts/import-json-to-mysql.ts` (run with `tsx` or compiled; read-only on the JSON files; dry-run default).

1. **Pre-flight:** assert DB name guard, assert tables exist (`migrate deploy` ran), resolve `CODE_STORAGE_PATH` the same way as `getStorageDir()`. On the VPS: first take a backup of the whole storage directory (`cp -a`/`tar`) and a `mysqldump` of the empty schema. Stop writes during the final run (short maintenance window, or run twice: a bulk import and a final delta run; both idempotent).
2. **Read each JSON file** with the same corrupt-file tolerance as `careersStore.readJson`. Skip `*.corrupt-*` and `*.tmp-*` files. Validate rows with Zod (reuse `careersSchemas`) and collect rejects in a report file (counts only, no personal data in logs).
3. **Upsert with natural keys** (`prisma.model.upsert` or `createMany({ skipDuplicates: true })` for large sets). Keys: `jobs.id` (and `slug` unique), `applications.id`, `code_packages.token`, `download_sessions.sessionToken`, `payment_links.id`, `custom_products.id`, `product_price_overrides.productId`. Running the script twice must produce the same row counts.
4. **Order (FK dependency):** jobs, then code_packages, then products, overrides, payment_links, then applications (set `jobId = null` if the job no longer exists, preserving `jobTitle`), then download_sessions (if `packageToken` missing, create a stub package row or set the session's package to the latest package for that product; report the count).
5. **Transformations:** `expiresAt` epoch ms to `DateTime`; `storagePath` to relative `storageFileName` (strip directory; if `storageFileName` is absent use `basename(storagePath)`); `deadline` `YYYY-MM-DD` to `Date`; `amount` numbers to `Decimal`; empty strings kept as-is; `cv.*` to flat columns; `jobType`/`workMode` empty string allowed for drafts.
6. **Files stay on disk.** Verify each referenced CV and ZIP exists (`existsSync`), log missing counts. Do not copy file contents into MySQL. Keep `CODE_STORAGE_PATH` as the file store (a MySQL BLOB would bloat the shared server and `max_allowed_packet` is unknown; the ZIP is 578 MB).
7. **Verification after import:** per-table `COUNT(*)` equals JSON array length (minus rejects); sample `SELECT` of 1 row per table by id; compare sums (`SUM(totalPaidCount)`, `SUM(downloadCount)`); open admin dashboard and compare lists.
8. **Cutover:** deploy the new build, run `migrate deploy`, run import, switch the app to DB repositories. Keep JSON files untouched as a rollback source for at least one release. Optionally support `STORAGE_BACKEND=json|mysql` for one release so a rollback is a config flip.
9. **Seed behavior:** `listPaymentLinks()` currently auto-creates storefront links for 8 built-in products. Move that to an idempotent `seedDefaultPaymentLinks()` upsert at startup (use `upsert` with `update: {}` so overrides are not clobbered) and keep the price override sync inside the pricing update transaction.

### 6.6 Concurrency and correctness improvements the DB gives (keep within scope)
- Replace the `withLock` promise chain and the lock-free `storageManager` writes with transactions: duplicate application guard inside `prisma.$transaction` (or check using the composite index; note there is no unique constraint because the guard is time-windowed); `downloadCount` with `{ increment: 1 }`; `totalPaidCount` with `{ increment: 1 }`.
- Slug uniqueness enforced by the `@unique` index; on a unique-violation (`P2002`) retry with the next suffix, preserving `uniqueSlug`.
- Write the CV file first, insert the row, and remove the file if the insert fails (same compensation as `submitApplication`).

## 7. Risks and mitigations

| # | Risk | Severity | Mitigation |
|---|---|---|---|
| R1 | The credentials in `.env` are a shared account with `ALL PRIVILEGES` on 12 other apps' databases. One leak or a wrong `DATABASE_URL` can destroy other products. The password was also pasted into chat. | High | Ask the host/admin to create a dedicated user limited to `sapwebsitedatabase`, rotate the shared password, never commit `.env` (it is in `.gitignore`), add DB-name guards to every script |
| R2 | Unencrypted connection to a public IP | High | Enable TLS in `DATABASE_URL` (`sslaccept=accept_invalid_certs` or supply the CA), restrict MySQL host/firewall to the VPS IP; test connectivity from the VPS, not only from the dev machine |
| R3 | No shadow DB, so `migrate dev` unusable | Medium | Use `migrate diff` + `migrate deploy`, local MySQL for dev (6.4) |
| R4 | Prisma engine not found in the Nitro bundle on the VPS | Medium | Externalize `@prisma/client`, binaryTargets `debian-openssl-3.0.x`, run `prisma generate` on the VPS, smoke test `.output/server/index.mjs` before go-live |
| R5 | Every storage function becomes async; missing an `await` silently returns Promises (e.g. `JSON.stringify(Promise)` gives `{}`) | Medium | Convert module by module with `tsc --noEmit` (`@typescript-eslint/no-floating-promises` helps); add API smoke tests for each endpoint in 4.1/4.2 |
| R6 | Import creates duplicates or loses data on the live VPS | Medium | Idempotent upserts, dry-run, backups, counts check, keep JSON files, run the final delta during a short freeze |
| R7 | Pool exhaustion on the shared server (`max_connections=151`) | Medium | `connection_limit=5` (or fewer), single client, no per-request clients, close on shutdown |
| R8 | `/api/payment/complete` lacks payment verification (pre-existing) | High (business) | Verify the Razorpay signature server-side, persist `Payment` with unique payment id, fail the webhook closed when no secret. Must not change the UI contract (still returns `token`, `portalUrl`, `downloadUrl`, `expiresAt`) |
| R9 | 578 MB ZIP read into memory per download | Medium | Stream with `createReadStream`; unrelated to the DB but in the same code path |
| R10 | Mixed lockfiles (npm + bun) drift | Low | Update both in the same commit, or ask the user which to keep; Lovable uses bun, `bunfig.toml` enforces a 24 h release-age guard |
| R11 | Lovable syncs commits from the pushed branch. A broken build on the connected branch breaks the editor, and rewriting pushed history is prohibited (AGENTS.md) | Medium | Develop on a feature branch or keep each commit buildable; no force-push/rebase of pushed commits |
| R12 | Timezone: server `time_zone=SYSTEM`; app compares deadlines in UTC (`todayUtc`) | Low | Use `DATETIME(3)` with UTC in Prisma (Prisma stores UTC); keep `deadline` as `DATE` and compare in UTC as now |
| R13 | PII (customer name/email/phone/address, applicant data, IPs, CVs) is moved to a shared server | Medium | Dedicated user (R1), TLS (R2), no PII in logs or the import report, restrict the CV download to admins (already enforced) |
| R14 | Multi-instance deployment (PM2 cluster) would split the in-memory throttles | Low | Single instance now; move throttles to a `LoginAttempt`/rate-limit table if scaling out |

## 8. Recommended implementation order (for the planning step)
1. Add Prisma 6 + client, `schema.prisma` (6.2), generate SQL with `migrate diff`, review, and add `scripts` (`db:generate`, `db:migrate` = `prisma migrate deploy`, `db:import`). Add the Nitro externals and `postinstall`. Verify `vite build` and that `node .output/server/index.mjs` starts and connects.
2. Create `src/server/database/prisma.ts` and env validation (reusing `getEnvVar`), with a DB-name guard.
3. Convert `careersStore.ts` to Prisma (async), update `careersApi.ts`, then `storageManager.ts` data functions, then `storageApi.ts` callers. Keep file I/O (CV, ZIP) on disk. Keep response shapes identical.
4. Write the import script (6.5) and test it against a local MySQL 8 with a copy of the JSON data, then dry-run against the VPS data.
5. Security fixes in the same area (R8, R9, CORS on admin routes), optional audit/login tables.
6. Update `.env.example` (`DATABASE_URL`, `DB_*`, no real values), README/deploy notes: VPS commands `bun install` (or `npm ci`), `npx prisma generate`, `npx prisma migrate deploy`, `npx tsx scripts/import-json-to-mysql.ts --dry-run`, build, restart.

## 9. Method and limits
- DB checks were read-only (`SELECT`, `SHOW`, `information_schema`). Row counts for tables were not needed since the database has no tables.
- Local JSON counts are from this machine's `CODE_STORAGE_PATH`. The VPS has its own live data; real volumes may be larger. The import script must be run against the VPS data.
- Prisma engine and Nitro behavior in section 5.2 comes from reading `vite.config.ts` and the built output size, and from public Prisma discussions ([discussion 21508](https://github.com/prisma/prisma/discussions/21508), [discussion 23048](https://github.com/prisma/orm/discussions/23048), [Prisma TanStack Start guide](https://www.prisma.io/docs/guides/frameworks/tanstack-start)). It was **not** tested by installing Prisma in the repo, because installing packages was out of scope. Verify with a real build in the implementation step.
- Content from external sources was summarized, not quoted.
