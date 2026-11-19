import { createHash, randomUUID } from "crypto";
import { unlinkSync, writeFileSync } from "fs";
import { Prisma, type Application as AppRow } from "@prisma/client";
import { prisma } from "../../database/prisma";
import {
  cvPath,
  type Application,
  type ApplicationStatus,
  type ApplyFields,
  type Job,
  type ValidatedCv,
} from "../../careersStore";

const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Row -> the nested shape the JSON store used. Deleted jobs (jobId NULL) map to "". */
export function toApplication(row: AppRow): Application {
  return {
    id: row.id,
    jobId: row.jobId ?? "",
    jobTitle: row.jobTitle,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    currentLocation: row.currentLocation,
    totalExperience: row.totalExperience,
    currentCompanyRole: row.currentCompanyRole,
    noticePeriod: row.noticePeriod,
    expectedCtc: row.expectedCtc,
    ...(row.currentCtc ? { currentCtc: row.currentCtc } : {}),
    ...(row.linkedin ? { linkedin: row.linkedin } : {}),
    ...(row.coverNote ? { coverNote: row.coverNote } : {}),
    cv: { storedName: row.cvStoredName, originalName: row.cvOriginalName, mime: row.cvMime, size: row.cvSize },
    status: row.status as ApplicationStatus,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    ip: row.ip,
  };
}

export async function listApplications(
  opts: { jobId?: string; status?: string } = {},
): Promise<(Application & { jobDeleted: boolean })[]> {
  const where: Prisma.ApplicationWhereInput = {};
  if (opts.jobId === "deleted") where.jobId = null;
  else if (opts.jobId) where.jobId = opts.jobId;
  if (opts.status) where.status = opts.status;
  const rows = await prisma.application.findMany({ where, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ ...toApplication(r), jobDeleted: r.jobId === null }));
}

export async function getApplication(id: string): Promise<Application | undefined> {
  const row = await prisma.application.findUnique({ where: { id } });
  return row ? toApplication(row) : undefined;
}

export async function updateApplicationStatus(id: string, status: ApplicationStatus): Promise<Application | null> {
  try {
    return toApplication(await prisma.application.update({ where: { id }, data: { status } }));
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return null;
    throw e;
  }
}

export async function countByJob(): Promise<Map<string, number>> {
  const groups = await prisma.application.groupBy({ by: ["jobId"], _count: { _all: true } });
  const counts = new Map<string, number>();
  for (const g of groups) if (g.jobId) counts.set(g.jobId, g._count._all);
  return counts;
}

function removeFile(path: string) {
  try {
    unlinkSync(path);
  } catch {
    /* ignore */
  }
}

/**
 * Duplicate guard + insert run in one transaction, serialised per (job, email) with a MySQL
 * named lock held on the transaction's connection. The CV is written first and removed if the
 * application is a duplicate or the insert fails.
 */
export async function submitApplication(
  job: Job,
  fields: ApplyFields,
  cv: ValidatedCv,
  ip: string,
): Promise<{ duplicate: true } | { application: Application }> {
  const storedName = `${randomUUID()}${cv.ext}`;
  const target = cvPath(storedName);
  if (!target) throw new Error("Invalid CV path");
  writeFileSync(target, cv.buf, { flag: "wx" });

  const email = fields.email.toLowerCase();
  const lockName = `apply:${createHash("sha1").update(`${job.id}|${email}`).digest("hex")}`;
  try {
    const result = await prisma.$transaction(async (tx) => {
      const got = await tx.$queryRaw<{ ok: number | bigint | null }[]>`SELECT GET_LOCK(${lockName}, 10) AS ok`;
      if (Number(got[0]?.ok) !== 1) return { duplicate: true as const };
      try {
        const dup = await tx.application.count({
          where: {
            jobId: job.id,
            email,
            createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
          },
        });
        if (dup > 0) return { duplicate: true as const };
        const row = await tx.application.create({
          data: {
            id: randomUUID(),
            jobId: job.id,
            jobTitle: job.title,
            fullName: fields.fullName,
            email: fields.email,
            phone: fields.phone,
            currentLocation: fields.currentLocation,
            totalExperience: fields.totalExperience,
            currentCompanyRole: fields.currentCompanyRole,
            noticePeriod: fields.noticePeriod,
            expectedCtc: fields.expectedCtc,
            currentCtc: fields.currentCtc || null,
            linkedin: fields.linkedin || null,
            coverNote: fields.coverNote || null,
            cvStoredName: storedName,
            cvOriginalName: cv.originalName,
            cvMime: cv.mime,
            cvSize: cv.buf.length,
            status: "new",
            ip,
          },
        });
        return { application: toApplication(row) };
      } finally {
        await tx.$queryRaw`SELECT RELEASE_LOCK(${lockName})`;
      }
    });
    if ("duplicate" in result) removeFile(target);
    return result;
  } catch (err) {
    removeFile(target);
    throw err;
  }
}
