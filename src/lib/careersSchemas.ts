import { z } from "zod";

export const JOB_TYPES = ["Full-time", "Part-time", "Contract", "Internship"] as const;
export const WORK_MODES = ["On-site", "Hybrid", "Remote"] as const;
export const APPLICATION_STATUSES = ["new", "reviewing", "shortlisted", "rejected", "hired"] as const;
export type JobType = (typeof JOB_TYPES)[number];
export type WorkMode = (typeof WORK_MODES)[number];
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const clean = (s: string) => s.replace(CONTROL_CHARS, "").trim();

const text = (max: number) => z.string().transform(clean).pipe(z.string().max(max));
const listOf = (maxItems: number, maxLen: number) =>
  z.array(z.string().transform(clean).pipe(z.string().min(1).max(maxLen))).max(maxItems);

const isRealDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

const jobBase = {
  title: z.string().transform(clean).pipe(z.string().min(3, "Title is required (min 3 characters)").max(150)),
  department: text(80),
  location: text(120),
  jobType: z.union([z.literal(""), z.enum(JOB_TYPES)]),
  workMode: z.union([z.literal(""), z.enum(WORK_MODES)]),
  experience: text(60),
  salaryRange: text(80).optional(),
  summary: text(500),
  description: text(10000),
  responsibilities: listOf(30, 300),
  requirements: listOf(30, 300),
  skills: listOf(40, 60),
  benefits: listOf(30, 300),
  openings: z.coerce.number().int().min(1).max(999).default(1),
  deadline: z
    .string()
    .transform(clean)
    .pipe(z.string().refine((s) => s === "" || isRealDate(s), "Use a valid date (YYYY-MM-DD)"))
    .optional(),
};

export const jobDraftSchema = z.object(jobBase);

export const jobPublishSchema = z.object({
  ...jobBase,
  department: text(80).pipe(z.string().min(2, "Department is required")),
  location: text(120).pipe(z.string().min(2, "Location is required")),
  jobType: z.enum(JOB_TYPES, { message: "Select a job type" }),
  workMode: z.enum(WORK_MODES, { message: "Select a work mode" }),
  experience: text(60).pipe(z.string().min(1, "Experience is required")),
  summary: text(500).pipe(z.string().min(10, "Summary is required (min 10 characters)")),
  description: text(10000).pipe(z.string().min(10, "Description is required (min 10 characters)")),
  responsibilities: listOf(30, 300).min(1, "Add at least one responsibility"),
  requirements: listOf(30, 300).min(1, "Add at least one requirement"),
});

export type JobInput = z.infer<typeof jobDraftSchema>;

export const applicationFieldsSchema = z.object({
  jobId: z.string().uuid(),
  fullName: z.string().transform(clean).pipe(z.string().min(2, "Full name is required").max(100)),
  email: z.string().transform(clean).pipe(z.string().email("Enter a valid email").max(254)),
  phone: z
    .string()
    .transform(clean)
    .pipe(z.string().regex(/^[+\d][\d\s\-()]{6,19}$/, "Enter a valid phone number")),
  currentLocation: z.string().transform(clean).pipe(z.string().min(2, "Current location is required").max(100)),
  totalExperience: z.string().transform(clean).pipe(z.string().min(1, "Total experience is required").max(40)),
  currentCompanyRole: z.string().transform(clean).pipe(z.string().min(2, "Current company / role is required").max(150)),
  noticePeriod: z.string().transform(clean).pipe(z.string().min(1, "Notice period is required").max(40)),
  expectedCtc: z.string().transform(clean).pipe(z.string().min(1, "Expected CTC is required").max(40)),
  currentCtc: text(40).optional(),
  linkedin: z
    .string()
    .transform(clean)
    .pipe(
      z
        .string()
        .max(300)
        .refine((s) => s === "" || /^https?:\/\/\S+$/i.test(s), "Enter a valid http(s) URL"),
    )
    .optional(),
  coverNote: text(2000).optional(),
  website: z.string().optional(), // honeypot
});

export const CV_EXTENSIONS = [".pdf", ".doc", ".docx"] as const;

export function validateCvFileClient(file: File | undefined | null): string | null {
  if (!file) return "CV is required";
  const lower = file.name.toLowerCase();
  if (!CV_EXTENSIONS.some((e) => lower.endsWith(e))) return "CV must be a PDF, DOC or DOCX file";
  if (file.size <= 0) return "CV file is empty";
  if (file.size > MAX_FILE_BYTES) return "CV must be 5 MB or smaller";
  return null;
}

export interface PublicJob {
  id: string;
  slug: string;
  title: string;
  department: string;
  location: string;
  jobType: JobType;
  workMode: WorkMode;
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
}
