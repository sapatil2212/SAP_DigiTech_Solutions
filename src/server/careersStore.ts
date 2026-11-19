import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  unlinkSync,
} from "fs";
import { join, resolve, basename, sep } from "path";
import { randomUUID } from "crypto";
import { getStorageDir } from "./storageManager";
import {
  JOB_TYPES,
  WORK_MODES,
  MAX_FILE_BYTES,
  type JobType,
  type WorkMode,
  type ApplicationStatus,
  type PublicJob,
} from "../lib/careersSchemas";

export type JobStatus = "draft" | "published";

export interface Job {
  id: string;
  slug: string;
  title: string;
  department: string;
  location: string;
  jobType: JobType | "";
  workMode: WorkMode | "";
  experience: string;
  salaryRange?: string;
  summary: string;
  description: string;
  responsibilities: string[];
  requirements: string[];
  skills: string[];
  benefits: string[];
  openings: number;
  deadline?: string;
  status: JobStatus;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
}

export interface Application {
  id: string;
  jobId: string;
  jobTitle: string;
  fullName: string;
  email: string;
  phone: string;
  currentLocation: string;
  totalExperience: string;
  currentCompanyRole: string;
  noticePeriod: string;
  expectedCtc: string;
  currentCtc?: string;
  linkedin?: string;
  coverNote?: string;
  cv: { storedName: string; originalName: string; mime: string; size: number };
  status: ApplicationStatus;
  createdAt: string;
  updatedAt: string;
  ip: string;
}

// ───────────── paths ─────────────

let loggedDir = false;
function careersDir(): string {
  const dir = join(getStorageDir(), "careers");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  if (!loggedDir) {
    loggedDir = true;
    console.log(`Careers storage directory: ${dir}`);
  }
  return dir;
}

export function cvDir(): string {
  const dir = join(careersDir(), "cvs");
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  return dir;
}

const jobsFile = () => join(careersDir(), "jobs.json");
const applicationsFile = () => join(careersDir(), "applications.json");

// ───────────── persistence helpers ─────────────

function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback;
  try {
    return JSON.parse(readFileSync(file, "utf-8")) as T;
  } catch {
    try {
      renameSync(file, `${file}.corrupt-${Date.now()}`);
    } catch {
      /* ignore */
    }
    console.error(`Careers data file was corrupt and moved aside: ${basename(file)}`);
    return fallback;
  }
}

function sleepSync(ms: number) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function writeJsonAtomic(file: string, data: unknown) {
  const tmp = `${file}.tmp-${randomUUID()}`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), "utf-8");
  let lastErr: unknown;
  for (let i = 0; i < 3; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EPERM" && code !== "EBUSY") break;
      sleepSync(25 * (i + 1));
    }
  }
  try {
    unlinkSync(tmp);
  } catch {
    /* ignore */
  }
  throw lastErr;
}

let chain: Promise<unknown> = Promise.resolve();
export function withLock<T>(task: () => Promise<T> | T): Promise<T> {
  const run = chain.then(() => task());
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// ───────────── jobs ─────────────

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SLUG_MAX = 80;

export function isValidSlug(s: string): boolean {
  return s.length <= SLUG_MAX && SLUG_RE.test(s);
}

export function slugify(title: string): string {
  const base = String(title)
    .replace(/\u00df/g, "ss")
    .replace(/[\u00e6\u00c6]/g, "ae")
    .replace(/[\u00f8\u00d8]/g, "o")
    .replace(/[\u0153\u0152]/g, "oe")
    .replace(/[\u0111\u0110]/g, "d")
    .replace(/[\u0142\u0141]/g, "l")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (base.length <= SLUG_MAX) return base || "job";
  // cap at a word boundary where possible
  const cut = base.slice(0, SLUG_MAX + 1);
  const lastDash = cut.lastIndexOf("-");
  const trimmed = lastDash > 0 ? cut.slice(0, lastDash) : base.slice(0, SLUG_MAX);
  return trimmed.replace(/-+$/, "") || "job";
}

/** Returns base, or base-2, base-3, ... not present in `taken`. Result stays within SLUG_MAX. */
export function uniqueSlug(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const head = base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, "");
    const candidate = `${head}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Idempotent: gives every job a valid, unique slug. Returns true if anything changed. */
function ensureSlugs(jobs: Job[]): boolean {
  const taken = new Set<string>();
  let changed = false;
  const pending: Job[] = [];
  for (const j of jobs) {
    if (typeof j.slug === "string" && isValidSlug(j.slug) && !taken.has(j.slug)) taken.add(j.slug);
    else pending.push(j);
  }
  for (const j of pending) {
    j.slug = uniqueSlug(slugify(j.title || ""), taken);
    taken.add(j.slug);
    changed = true;
  }
  return changed;
}

export function readJobs(): Job[] {
  const jobs = readJson<Job[]>(jobsFile(), []);
  if (ensureSlugs(jobs)) {
    try {
      writeJsonAtomic(jobsFile(), jobs);
    } catch (e) {
      console.error("Careers slug backfill could not be persisted:", e);
    }
  }
  return jobs;
}

export function readApplications(): Application[] {
  return readJson<Application[]>(applicationsFile(), []);
}

export function getJobBySlug(slug: string): Job | undefined {
  return readJobs().find((j) => j.slug === slug);
}
export function getJob(id: string): Job | undefined {
  return readJobs().find((j) => j.id === id);
}

export function todayUtc(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Deadline day is inclusive, evaluated in UTC. */
export function isJobOpen(job: Job): boolean {
  if (job.status !== "published") return false;
  return !job.deadline || job.deadline >= todayUtc();
}

export function toPublicJob(job: Job): PublicJob {
  return {
    id: job.id,
    slug: job.slug,
    title: job.title,
    department: job.department,
    location: job.location,
    jobType: job.jobType as JobType,
    workMode: job.workMode as WorkMode,
    experience: job.experience,
    salaryRange: job.salaryRange || undefined,
    summary: job.summary,
    description: job.description,
    responsibilities: job.responsibilities,
    requirements: job.requirements,
    skills: job.skills,
    benefits: job.benefits,
    openings: job.openings,
    deadline: job.deadline || undefined,
  };
}

export function listPublicJobs(): PublicJob[] {
  return readJobs()
    .filter(isJobOpen)
    .sort((a, b) => (b.publishedAt || "").localeCompare(a.publishedAt || ""))
    .map(toPublicJob);
}

export type JobFields = Omit<Job, "id" | "slug" | "status" | "createdAt" | "updatedAt" | "publishedAt">;

export function createJob(fields: JobFields): Promise<Job> {
  return withLock(() => {
    const jobs = readJobs();
    const now = new Date().toISOString();
    const job: Job = {
      ...fields,
      id: randomUUID(),
      slug: uniqueSlug(slugify(fields.title), new Set(jobs.map((j) => j.slug))),
      status: "draft",
      createdAt: now,
      updatedAt: now,
    };
    jobs.push(job);
    writeJsonAtomic(jobsFile(), jobs);
    return job;
  });
}

export function updateJob(id: string, fields: JobFields): Promise<Job | null> {
  return withLock(() => {
    const jobs = readJobs();
    const idx = jobs.findIndex((j) => j.id === id);
    if (idx === -1) return null;
    const prev = jobs[idx];
    jobs[idx] = {
      ...prev,
      ...fields,
      id: prev.id,
      slug: prev.publishedAt
        ? prev.slug
        : uniqueSlug(slugify(fields.title), new Set(jobs.filter((_, i) => i !== idx).map((j) => j.slug))),
      status: prev.status,
      createdAt: prev.createdAt,
      publishedAt: prev.publishedAt,
      updatedAt: new Date().toISOString(),
    };
    writeJsonAtomic(jobsFile(), jobs);
    return jobs[idx];
  });
}

export function deleteJob(id: string): Promise<boolean> {
  return withLock(() => {
    const jobs = readJobs();
    const next = jobs.filter((j) => j.id !== id);
    if (next.length === jobs.length) return false;
    writeJsonAtomic(jobsFile(), next);
    return true;
  });
}

/** Sets status. Caller must validate publish-completeness before calling with published=true. */
export function setJobPublished(
  id: string,
  published: boolean,
  validate?: (job: Job) => string | null | Record<string, string>,
): Promise<{ job?: Job; error?: Record<string, string> | string; notFound?: boolean }> {
  return withLock(() => {
    const jobs = readJobs();
    const idx = jobs.findIndex((j) => j.id === id);
    if (idx === -1) return { notFound: true };
    if (published && validate) {
      const problem = validate(jobs[idx]);
      if (problem) return { error: problem };
    }
    const now = new Date().toISOString();
    jobs[idx] = {
      ...jobs[idx],
      status: published ? "published" : "draft",
      publishedAt: published ? jobs[idx].publishedAt || now : jobs[idx].publishedAt,
      updatedAt: now,
    };
    writeJsonAtomic(jobsFile(), jobs);
    return { job: jobs[idx] };
  });
}

// ───────────── applications ─────────────

export function updateApplicationStatus(id: string, status: ApplicationStatus): Promise<Application | null> {
  return withLock(() => {
    const apps = readApplications();
    const idx = apps.findIndex((a) => a.id === id);
    if (idx === -1) return null;
    apps[idx] = { ...apps[idx], status, updatedAt: new Date().toISOString() };
    writeJsonAtomic(applicationsFile(), apps);
    return apps[idx];
  });
}

export function getApplication(id: string): Application | undefined {
  return readApplications().find((a) => a.id === id);
}

// ───────────── CV handling ─────────────

const CV_MIME: Record<string, string[]> = {
  ".pdf": ["application/pdf"],
  ".doc": ["application/msword"],
  ".docx": ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
};

export class CvError extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}

export function sanitizeFilename(name: string, ext: string): string {
  const base = basename(String(name).replace(/\\/g, "/"))
    .replace(/[^A-Za-z0-9._ -]/g, "_")
    .replace(/\.{2,}/g, ".")
    .trim()
    .slice(0, 120);
  return base && base !== "." ? base : `cv${ext}`;
}

export function matchesMagic(ext: string, buf: Buffer): boolean {
  if (ext === ".pdf") return buf.subarray(0, 4).toString("latin1") === "%PDF";
  if (ext === ".docx") return buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;
  if (ext === ".doc") {
    const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
    return buf.length >= 8 && sig.every((b, i) => buf[i] === b);
  }
  return false;
}

export interface ValidatedCv {
  buf: Buffer;
  ext: string;
  mime: string;
  originalName: string;
}

/** Pure byte/metadata validation, no I/O. */
export async function validateCv(file: File): Promise<ValidatedCv> {
  const name = file.name || "";
  const dot = name.lastIndexOf(".");
  const ext = dot >= 0 ? name.slice(dot).toLowerCase() : "";
  if (!CV_MIME[ext]) throw new CvError("CV must be a PDF, DOC or DOCX file");
  if (file.size <= 0) throw new CvError("CV file is empty");
  if (file.size > MAX_FILE_BYTES) throw new CvError("CV must be 5 MB or smaller", 413);
  const declared = (file.type || "").toLowerCase();
  if (declared && declared !== "application/octet-stream" && !CV_MIME[ext].includes(declared)) {
    throw new CvError("CV file type does not match its extension");
  }
  const buf = Buffer.from(await file.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_FILE_BYTES) throw new CvError("CV must be between 1 byte and 5 MB");
  if (!matchesMagic(ext, buf)) throw new CvError("File content does not match its type");
  return { buf, ext, mime: CV_MIME[ext][0], originalName: sanitizeFilename(name, ext) };
}

export function cvPath(storedName: string): string | null {
  const dir = resolve(cvDir());
  const p = resolve(join(dir, storedName));
  return p.startsWith(dir + sep) ? p : null;
}

export type ApplyFields = Omit<
  Application,
  "id" | "jobTitle" | "cv" | "status" | "createdAt" | "updatedAt" | "ip"
>;

/** Single lock section: duplicate guard, CV write, append. */
export function submitApplication(
  job: Job,
  fields: ApplyFields,
  cv: ValidatedCv,
  ip: string,
): Promise<{ duplicate: true } | { application: Application }> {
  return withLock(() => {
    const apps = readApplications();
    const email = fields.email.toLowerCase();
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    const dup = apps.some(
      (a) => a.jobId === job.id && a.email.toLowerCase() === email && Date.parse(a.createdAt) >= cutoff,
    );
    if (dup) return { duplicate: true as const };

    const storedName = `${randomUUID()}${cv.ext}`;
    const target = cvPath(storedName);
    if (!target) throw new Error("Invalid CV path");
    writeFileSync(target, cv.buf, { flag: "wx" });

    const now = new Date().toISOString();
    const application: Application = {
      ...fields,
      email: fields.email,
      id: randomUUID(),
      jobId: job.id,
      jobTitle: job.title,
      cv: { storedName, originalName: cv.originalName, mime: cv.mime, size: cv.buf.length },
      status: "new",
      createdAt: now,
      updatedAt: now,
      ip,
    };
    try {
      apps.push(application);
      writeJsonAtomic(applicationsFile(), apps);
    } catch (err) {
      try {
        unlinkSync(target);
      } catch {
        /* ignore */
      }
      throw err;
    }
    return { application };
  });
}

export { JOB_TYPES, WORK_MODES };
