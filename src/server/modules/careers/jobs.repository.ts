import { randomUUID } from "crypto";
import { Prisma, type Job as JobRow } from "@prisma/client";
import { prisma } from "../../database/prisma";
import {
  isJobOpen,
  slugify,
  toPublicJob,
  uniqueSlug,
  type Job,
  type JobFields,
} from "../../careersStore";
import type { PublicJob } from "../../../lib/careersSchemas";

const MAX_SLUG_RETRIES = 5;

export function isUniqueViolation(e: unknown, field?: string): boolean {
  if (!(e instanceof Prisma.PrismaClientKnownRequestError) || e.code !== "P2002") return false;
  if (!field) return true;
  const target = (e.meta as { target?: unknown } | undefined)?.target;
  return Array.isArray(target) ? target.some((t) => String(t).includes(field)) : String(target ?? "").includes(field);
}

const asList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Row -> the exact shape the JSON store used to return. */
export function toJob(row: JobRow): Job {
  return {
    id: row.id,
    slug: row.slug,
    title: row.title,
    department: row.department,
    location: row.location,
    jobType: row.jobType as Job["jobType"],
    workMode: row.workMode as Job["workMode"],
    experience: row.experience,
    ...(row.salaryRange ? { salaryRange: row.salaryRange } : {}),
    summary: row.summary,
    description: row.description,
    responsibilities: asList(row.responsibilities),
    requirements: asList(row.requirements),
    skills: asList(row.skills),
    benefits: asList(row.benefits),
    openings: row.openings,
    ...(row.deadline ? { deadline: row.deadline.toISOString().slice(0, 10) } : {}),
    status: row.status as Job["status"],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ...(row.publishedAt ? { publishedAt: row.publishedAt.toISOString() } : {}),
  };
}

function fieldData(f: JobFields) {
  return {
    title: f.title,
    department: f.department,
    location: f.location,
    jobType: f.jobType,
    workMode: f.workMode,
    experience: f.experience,
    salaryRange: f.salaryRange || null,
    summary: f.summary,
    description: f.description,
    responsibilities: f.responsibilities,
    requirements: f.requirements,
    skills: f.skills,
    benefits: f.benefits,
    openings: f.openings,
    deadline: f.deadline ? new Date(`${f.deadline}T00:00:00.000Z`) : null,
  };
}

/** Slugs that could collide with candidates derived from `base`. */
async function takenSlugs(base: string, excludeId?: string): Promise<Set<string>> {
  const rows = await prisma.job.findMany({
    where: { slug: { startsWith: base.slice(0, 70) }, ...(excludeId ? { id: { not: excludeId } } : {}) },
    select: { slug: true },
  });
  return new Set(rows.map((r) => r.slug));
}

export async function listJobs(): Promise<Job[]> {
  const rows = await prisma.job.findMany({ orderBy: { updatedAt: "desc" } });
  return rows.map(toJob);
}

export async function getJobById(id: string): Promise<Job | undefined> {
  const row = await prisma.job.findUnique({ where: { id } });
  return row ? toJob(row) : undefined;
}

export async function getJobBySlug(slug: string): Promise<Job | undefined> {
  const row = await prisma.job.findUnique({ where: { slug } });
  return row ? toJob(row) : undefined;
}

export async function listPublicJobs(): Promise<PublicJob[]> {
  const rows = await prisma.job.findMany({ where: { status: "published" }, orderBy: { publishedAt: "desc" } });
  return rows.map(toJob).filter(isJobOpen).map(toPublicJob);
}

/** Slug uniqueness is enforced by the unique index; a P2002 on slug re-reads and retries. */
export async function createJob(fields: JobFields): Promise<Job> {
  const base = slugify(fields.title);
  for (let attempt = 0; ; attempt++) {
    const slug = uniqueSlug(base, await takenSlugs(base));
    try {
      const row = await prisma.job.create({
        data: { ...fieldData(fields), id: randomUUID(), slug, status: "draft" },
      });
      return toJob(row);
    } catch (e) {
      if (attempt < MAX_SLUG_RETRIES && isUniqueViolation(e, "slug")) continue;
      throw e;
    }
  }
}

export async function updateJob(id: string, fields: JobFields): Promise<Job | null> {
  const base = slugify(fields.title);
  for (let attempt = 0; ; attempt++) {
    const prev = await prisma.job.findUnique({ where: { id } });
    if (!prev) return null;
    // Published jobs keep their URL stable.
    const slug = prev.publishedAt ? prev.slug : uniqueSlug(base, await takenSlugs(base, id));
    try {
      const row = await prisma.job.update({ where: { id }, data: { ...fieldData(fields), slug } });
      return toJob(row);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return null;
      if (attempt < MAX_SLUG_RETRIES && isUniqueViolation(e, "slug")) continue;
      throw e;
    }
  }
}

export async function deleteJob(id: string): Promise<boolean> {
  try {
    await prisma.job.delete({ where: { id } });
    return true;
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return false;
    throw e;
  }
}

/** Caller supplies `validate` for publish-completeness. Read + write run in one transaction. */
export async function setJobPublished(
  id: string,
  published: boolean,
  validate?: (job: Job) => string | null | Record<string, string>,
): Promise<{ job?: Job; error?: Record<string, string> | string; notFound?: boolean }> {
  return prisma.$transaction(async (tx) => {
    const row = await tx.job.findUnique({ where: { id } });
    if (!row) return { notFound: true };
    if (published && validate) {
      const problem = validate(toJob(row));
      if (problem) return { error: problem };
    }
    const updated = await tx.job.update({
      where: { id },
      data: {
        status: published ? "published" : "draft",
        publishedAt: published ? row.publishedAt || new Date() : row.publishedAt,
      },
    });
    return { job: toJob(updated) };
  });
}
