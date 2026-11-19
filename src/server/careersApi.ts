import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { readFileSync } from "fs";
import { z } from "zod";
import { getEnvVar, sendAdminNewApplicationEmail } from "./emailService";
import {
  APPLICATION_STATUSES,
  applicationFieldsSchema,
  jobDraftSchema,
  jobPublishSchema,
  MAX_FILE_BYTES,
} from "../lib/careersSchemas";
import {
  CvError,
  createJob,
  cvPath,
  deleteJob,
  getApplication,
  getJob,
  isJobOpen,
  listPublicJobs,
  readApplications,
  readJobs,
  setJobPublished,
  submitApplication,
  toPublicJob,
  updateApplicationStatus,
  updateJob,
  validateCv,
  type Job,
  type JobFields,
} from "./careersStore";
import { JdError, analyzeJd, validateJdUpload } from "./geminiJd";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MULTIPART_BYTES = 6 * 1024 * 1024;
const MAX_JSON_BYTES = 200 * 1024;
const TOKEN_TTL_SECONDS = 12 * 60 * 60;

const baseHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...baseHeaders, ...extra } });
}

const err = (message: string, status: number, extra: Record<string, string> = {}) =>
  json({ error: message }, status, extra);

function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

const validationFailed = (error: z.ZodError) =>
  json({ error: "Validation failed", fields: fieldErrors(error) }, 400);

// ───────────── admin auth (HMAC token, node:crypto only) ─────────────

const fallbackSecret = randomBytes(32);

function signingKey(): Buffer {
  const configured = getEnvVar("ADMIN_AUTH_SECRET");
  return configured ? Buffer.from(configured, "utf-8") : fallbackSecret;
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function sign(data: string): Buffer {
  return createHmac("sha256", signingKey()).update(data).digest();
}

function safeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function issueToken(): { token: string; expiresAt: number } {
  const exp = Math.floor(Date.now() / 1000) + TOKEN_TTL_SECONDS;
  const head = b64u(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = b64u(JSON.stringify({ exp }));
  const signature = b64u(sign(`${head}.${payload}`));
  return { token: `${head}.${payload}.${signature}`, expiresAt: exp * 1000 };
}

export function verifyToken(token: string): boolean {
  if (!getEnvVar("ADMIN_PASSWORD")) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [head, payload, signature] = parts;
  try {
    if (!safeEqual(sign(`${head}.${payload}`), Buffer.from(signature, "base64url"))) return false;
    const { exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    return typeof exp === "number" && exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function isAdmin(request: Request): boolean {
  const auth = request.headers.get("authorization") || "";
  const m = /^Bearer\s+(\S+)$/i.exec(auth);
  return !!m && verifyToken(m[1]);
}

// ───────────── throttles ─────────────

const MAP_CAP = 10_000;
function prune(map: Map<string, number[]>, windowMs: number, key: string): number[] {
  if (map.size > MAP_CAP) map.clear();
  const now = Date.now();
  const arr = (map.get(key) || []).filter((t) => now - t < windowMs);
  map.set(key, arr);
  return arr;
}

function clientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  return (xff?.split(",")[0] || "").trim().slice(0, 64) || "unknown";
}

const LOGIN_WINDOW = 15 * 60 * 1000;
const loginFailsByIp = new Map<string, number[]>();
let loginFailsGlobal: number[] = [];

function loginRetryAfter(ip: string): number {
  const now = Date.now();
  loginFailsGlobal = loginFailsGlobal.filter((t) => now - t < LOGIN_WINDOW);
  const perIp = prune(loginFailsByIp, LOGIN_WINDOW, ip);
  const overs: number[] = [];
  if (perIp.length >= 5) overs.push(perIp[0] + LOGIN_WINDOW - now);
  if (loginFailsGlobal.length >= 20) overs.push(loginFailsGlobal[0] + LOGIN_WINDOW - now);
  return overs.length ? Math.max(1, Math.ceil(Math.max(...overs) / 1000)) : 0;
}

const applyHits = new Map<string, number[]>();
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function applyRetryAfter(ip: string): number {
  const arr = prune(applyHits, DAY, ip);
  const now = Date.now();
  const lastHour = arr.filter((t) => now - t < HOUR);
  if (lastHour.length >= 5) return Math.ceil((lastHour[0] + HOUR - now) / 1000);
  if (arr.length >= 20) return Math.ceil((arr[0] + DAY - now) / 1000);
  arr.push(now);
  return 0;
}

// ───────────── helpers ─────────────

async function readJsonBody(request: Request): Promise<unknown | Response> {
  const raw = await request.text();
  if (raw.length > MAX_JSON_BYTES) return err("Request body too large", 413);
  try {
    return JSON.parse(raw);
  } catch {
    return err("Invalid JSON body", 400);
  }
}

const tooLarge = (request: Request) => {
  const len = Number(request.headers.get("content-length") || 0);
  return Number.isFinite(len) && len > MAX_MULTIPART_BYTES;
};

function toJobFields(data: z.infer<typeof jobDraftSchema>): JobFields {
  return {
    title: data.title,
    department: data.department,
    location: data.location,
    jobType: data.jobType,
    workMode: data.workMode,
    experience: data.experience,
    salaryRange: data.salaryRange || undefined,
    summary: data.summary,
    description: data.description,
    responsibilities: data.responsibilities,
    requirements: data.requirements,
    skills: data.skills,
    benefits: data.benefits,
    openings: data.openings,
    deadline: data.deadline || undefined,
  };
}

function publishProblem(job: Job): Record<string, string> | null {
  const r = jobPublishSchema.safeParse(job);
  return r.success ? null : fieldErrors(r.error);
}

function safeAsciiFilename(name: string): string {
  return name.replace(/[^A-Za-z0-9._ -]/g, "_");
}

// ───────────── router ─────────────

export async function handleCareersApi(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  if (path !== "/api/careers" && !path.startsWith("/api/careers/")) return null;

  try {
    return await route(request, url, path);
  } catch (e) {
    console.error("Careers API error:", e);
    return err("Internal server error", 500);
  }
}

async function route(request: Request, url: URL, path: string): Promise<Response> {
  const method = request.method;

  if (method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  }

  // ── public ──
  if (path === "/api/careers/jobs") {
    if (method !== "GET") return err("Method not allowed", 405);
    return json({ jobs: listPublicJobs() });
  }

  const publicJob = /^\/api\/careers\/jobs\/([^/]+)$/.exec(path);
  if (publicJob) {
    if (method !== "GET") return err("Method not allowed", 405);
    const id = publicJob[1];
    const job = UUID_RE.test(id) ? getJob(id) : undefined;
    if (!job || job.status !== "published") return err("Job not found", 404);
    return json({ job: toPublicJob(job), open: isJobOpen(job) });
  }

  if (path === "/api/careers/apply") {
    if (method !== "POST") return err("Method not allowed", 405);
    return handleApply(request);
  }

  // ── admin ──
  if (path === "/api/careers/admin/login") {
    if (method !== "POST") return err("Method not allowed", 405);
    return handleLogin(request);
  }

  if (path.startsWith("/api/careers/admin/")) {
    if (!isAdmin(request)) return err("Unauthorized", 401);
    return routeAdmin(request, url, path);
  }

  return err("Not found", 404);
}

async function handleLogin(request: Request): Promise<Response> {
  const expected = getEnvVar("ADMIN_PASSWORD");
  if (!expected) return err("Admin auth not configured", 503);
  const ip = clientIp(request);
  const retry = loginRetryAfter(ip);
  if (retry > 0) return err("Too many failed attempts. Try again later.", 429, { "Retry-After": String(retry) });

  const body = await readJsonBody(request);
  if (body instanceof Response) return body;
  const password = typeof (body as any)?.password === "string" ? (body as any).password : "";
  if (!safeEqual(Buffer.from(password, "utf-8"), Buffer.from(expected, "utf-8"))) {
    loginFailsGlobal.push(Date.now());
    prune(loginFailsByIp, LOGIN_WINDOW, ip).push(Date.now());
    return err("Invalid password", 401);
  }
  return json(issueToken());
}

async function handleApply(request: Request): Promise<Response> {
  if (tooLarge(request)) return err("Request too large", 413);
  const ip = clientIp(request);
  const retry = applyRetryAfter(ip);
  if (retry > 0) return err("Too many applications. Please try again later.", 429, { "Retry-After": String(retry) });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return err("Invalid form submission", 400);
  }

  if (String(form.get("website") ?? "").trim() !== "") return json({ success: true });

  const raw: Record<string, string> = {};
  for (const key of Object.keys(applicationFieldsSchema.shape)) {
    const v = form.get(key);
    if (typeof v === "string") raw[key] = v;
  }
  const parsed = applicationFieldsSchema.safeParse(raw);
  const cvEntry = form.get("cv");
  const cvFile = cvEntry instanceof File ? cvEntry : null;
  if (!parsed.success || !cvFile) {
    const fields = parsed.success ? {} : fieldErrors(parsed.error);
    if (!cvFile) fields.cv = "CV is required";
    return json({ error: "Validation failed", fields }, 400);
  }

  const job = getJob(parsed.data.jobId);
  if (!job || !isJobOpen(job)) {
    return err("This position is no longer accepting applications", 409);
  }

  let cv;
  try {
    cv = await validateCv(cvFile);
  } catch (e) {
    if (e instanceof CvError) {
      return json({ error: e.message, fields: { cv: e.message } }, e.status);
    }
    throw e;
  }

  const { website: _website, jobId: _jobId, ...fields } = parsed.data;
  const result = await submitApplication(
    job,
    {
      ...fields,
      currentCtc: fields.currentCtc || undefined,
      linkedin: fields.linkedin || undefined,
      coverNote: fields.coverNote || undefined,
    } as any,
    cv,
    ip,
  );
  if ("duplicate" in result) {
    return err("You have already applied for this position recently", 409);
  }
  const app = result.application;
  void sendAdminNewApplicationEmail({
    fullName: app.fullName,
    email: app.email,
    jobTitle: app.jobTitle,
    location: app.currentLocation,
    experience: app.totalExperience,
  }).catch(() => undefined);
  return json({ success: true, applicationId: app.id }, 201);
}

async function routeAdmin(request: Request, url: URL, path: string): Promise<Response> {
  const method = request.method;

  if (path === "/api/careers/admin/jobs") {
    if (method === "GET") {
      const counts = new Map<string, number>();
      for (const a of readApplications()) counts.set(a.jobId, (counts.get(a.jobId) || 0) + 1);
      const jobs = readJobs()
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((j) => ({ ...j, applicantCount: counts.get(j.id) || 0 }));
      return json({ jobs });
    }
    if (method === "POST") {
      const body = await readJsonBody(request);
      if (body instanceof Response) return body;
      const parsed = jobDraftSchema.safeParse(body);
      if (!parsed.success) return validationFailed(parsed.error);
      return json({ job: await createJob(toJobFields(parsed.data)) }, 201);
    }
    return err("Method not allowed", 405);
  }

  const jobRoute = /^\/api\/careers\/admin\/jobs\/([^/]+)(\/publish)?$/.exec(path);
  if (jobRoute) {
    const id = jobRoute[1];
    if (!UUID_RE.test(id)) return err("Job not found", 404);

    if (jobRoute[2]) {
      if (method !== "POST") return err("Method not allowed", 405);
      const body = await readJsonBody(request);
      if (body instanceof Response) return body;
      const published = (body as any)?.published;
      if (typeof published !== "boolean") return err("'published' must be a boolean", 400);
      const res = await setJobPublished(id, published, publishProblem);
      if (res.notFound) return err("Job not found", 404);
      if (res.error) return json({ error: "Validation failed", fields: res.error }, 400);
      return json({ job: res.job });
    }

    if (method === "PUT") {
      const body = await readJsonBody(request);
      if (body instanceof Response) return body;
      const existing = getJob(id);
      if (!existing) return err("Job not found", 404);
      const schema = existing.status === "published" ? jobPublishSchema : jobDraftSchema;
      const parsed = schema.safeParse(body);
      if (!parsed.success) return validationFailed(parsed.error);
      const job = await updateJob(id, toJobFields(parsed.data as z.infer<typeof jobDraftSchema>));
      return job ? json({ job }) : err("Job not found", 404);
    }
    if (method === "DELETE") {
      return (await deleteJob(id)) ? json({ success: true }) : err("Job not found", 404);
    }
    return err("Method not allowed", 405);
  }

  if (path === "/api/careers/admin/analyze-jd") {
    if (method !== "POST") return err("Method not allowed", 405);
    if (tooLarge(request)) return err("File must be 5 MB or smaller", 413);
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return err("Invalid upload", 400);
    }
    const file = form.get("file");
    if (!(file instanceof File)) return err("A file is required", 400);
    try {
      if (file.size > MAX_FILE_BYTES) throw new JdError("File must be 5 MB or smaller", 413);
      const buf = Buffer.from(await file.arrayBuffer());
      const kind = validateJdUpload(file.name || "", file.type || "", buf);
      return json({ fields: await analyzeJd(kind, buf) });
    } catch (e) {
      if (e instanceof JdError) return err(e.message, e.status);
      throw e;
    }
  }

  if (path === "/api/careers/admin/applications") {
    if (method !== "GET") return err("Method not allowed", 405);
    const jobId = url.searchParams.get("jobId") || "";
    const status = url.searchParams.get("status") || "";
    if (jobId && jobId !== "deleted" && !UUID_RE.test(jobId)) return err("Invalid jobId", 400);
    if (status && !(APPLICATION_STATUSES as readonly string[]).includes(status)) return err("Invalid status", 400);
    const existingIds = new Set(readJobs().map((j) => j.id));
    const apps = readApplications()
      .filter((a) => {
        if (jobId === "deleted") return !existingIds.has(a.jobId);
        return !jobId || a.jobId === jobId;
      })
      .filter((a) => !status || a.status === status)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((a) => ({ ...a, jobDeleted: !existingIds.has(a.jobId) }));
    return json({ applications: apps });
  }

  const appRoute = /^\/api\/careers\/admin\/applications\/([^/]+)(\/cv)?$/.exec(path);
  if (appRoute) {
    const id = appRoute[1];
    if (!UUID_RE.test(id)) return err("Application not found", 404);

    if (appRoute[2]) {
      if (method !== "GET") return err("Method not allowed", 405);
      const app = getApplication(id);
      const file = app ? cvPath(app.cv.storedName) : null;
      if (!app || !file) return err("Application not found", 404);
      let data: Buffer;
      try {
        data = readFileSync(file);
      } catch {
        console.error(`CV file missing on disk for application ${id}`);
        return err("CV file not found", 404);
      }
      return new Response(new Uint8Array(data), {
        status: 200,
        headers: {
          "Content-Type": app.cv.mime,
          "Content-Disposition": `attachment; filename="${safeAsciiFilename(app.cv.originalName)}"; filename*=UTF-8''${encodeURIComponent(app.cv.originalName)}`,
          "X-Content-Type-Options": "nosniff",
          "Cache-Control": "no-store",
        },
      });
    }

    if (method === "PATCH") {
      const body = await readJsonBody(request);
      if (body instanceof Response) return body;
      const parsed = z.object({ status: z.enum(APPLICATION_STATUSES) }).safeParse(body);
      if (!parsed.success) return validationFailed(parsed.error);
      const updated = await updateApplicationStatus(id, parsed.data.status);
      return updated ? json({ application: updated }) : err("Application not found", 404);
    }
    return err("Method not allowed", 405);
  }

  return err("Not found", 404);
}
