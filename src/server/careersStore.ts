import { existsSync, mkdirSync } from "fs";
import { join, resolve, basename, sep } from "path";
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

export type { ApplicationStatus };
export type { ApplicationStatus };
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

export type JobFields = Omit<Job, "id" | "slug" | "status" | "createdAt" | "updatedAt" | "publishedAt">;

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

export { JOB_TYPES, WORK_MODES };
