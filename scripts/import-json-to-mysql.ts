/**
 * Idempotent JSON -> MySQL import (report section 6.5).
 *
 *   npm run db:import                       dry-run (default): reads JSON, validates, reports. Writes nothing.
 *   npm run db:import -- --apply            backup JSON/metadata files, then upsert in FK order (one transaction)
 *   Options: --storage <dir>   storage directory (default: CODE_STORAGE_PATH, else ./storage/codes)
 *            --backup-dir <dir> where timestamped backups go (default: <storage>/../json-import-backups)
 *
 * Safety: DB-name guard first; the source JSON files are only ever read (hashes are compared before and
 * after the run); output contains counts and field names only, never row values or secrets.
 * Re-running with --apply upserts the same natural keys, so row counts stay identical. An upsert overwrites
 * the row with the JSON values, so run it before cutover while the JSON files are still the source of truth.
 */
import { createHash } from "crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "fs";
import { basename, join, relative, resolve } from "path";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { getEnvVar, getServerEnv } from "../src/server/config/env";
import { assertAllowedDatabase } from "../src/server/database/dbGuard";
import { disconnectPrisma, prisma } from "../src/server/database/prisma";
import { isValidSlug, slugify, uniqueSlug } from "../src/server/careersStore";
import { normalizeProductId } from "../src/server/storageManager";

const MAX_BACKUP_FILE_BYTES = 25 * 1024 * 1024;

const args = process.argv.slice(2);
const apply = args.includes("--apply");
function argValue(name: string): string | undefined {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

/* ───────────────────────── report plumbing (counts only) ───────────────────────── */

type TableName =
  | "jobs"
  | "code_packages"
  | "custom_products"
  | "product_price_overrides"
  | "payment_links"
  | "applications"
  | "download_sessions";

interface TableReport {
  file: string;
  fileState: "ok" | "missing" | "corrupt" | "not-an-array";
  read: number;
  valid: number;
  rejected: number;
  duplicatesInSource: number;
  rejectReasons: Record<string, number>;
  notes: Record<string, number>;
  created?: number;
  updated?: number;
  dbCount?: number;
}

const report: Record<TableName, TableReport> = {} as Record<TableName, TableReport>;
function newReport(table: TableName, file: string): TableReport {
  const r: TableReport = {
    file,
    fileState: "ok",
    read: 0,
    valid: 0,
    rejected: 0,
    duplicatesInSource: 0,
    rejectReasons: {},
    notes: {},
  };
  report[table] = r;
  return r;
}
function bump(map: Record<string, number>, key: string, by = 1) {
  map[key] = (map[key] ?? 0) + by;
}

/* ───────────────────────── storage + read-only JSON access ───────────────────────── */

function resolveStorageDir(): string {
  const explicit = argValue("--storage") || getEnvVar("CODE_STORAGE_PATH");
  if (explicit && existsSync(explicit)) return resolve(explicit);
  return resolve(process.cwd(), "storage", "codes");
}

const storageDir = resolveStorageDir();
const careersDir = join(storageDir, "careers");
const SOURCE_FILES = [
  join(careersDir, "jobs.json"),
  join(careersDir, "applications.json"),
  join(storageDir, "manifest.json"),
  join(storageDir, "sessions.json"),
  join(storageDir, "payment_links.json"),
  join(storageDir, "custom_products.json"),
  join(storageDir, "product_pricing.json"),
];

function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function snapshotHashes(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of SOURCE_FILES) if (existsSync(f)) out[relative(storageDir, f)] = sha256File(f);
  return out;
}

/** Same tolerance as careersStore.readJson, but never moves or rewrites a corrupt file. */
function readJsonRead(file: string, r: TableReport): unknown {
  if (!existsSync(file)) {
    r.fileState = "missing";
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(file, "utf-8"));
  } catch {
    r.fileState = "corrupt";
    return undefined;
  }
}

function loadArray(file: string, r: TableReport): unknown[] {
  const data = readJsonRead(file, r);
  if (data === undefined) return [];
  if (!Array.isArray(data)) {
    r.fileState = "not-an-array";
    return [];
  }
  return data;
}

/** Counts stray *.corrupt-* / *.tmp-* files that are intentionally skipped. */
function countSkippedArtifacts(): number {
  let n = 0;
  for (const dir of [storageDir, careersDir]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) if (/\.(corrupt|tmp)-/i.test(name) || /\.tmp$/i.test(name)) n++;
  }
  return n;
}

/* ───────────────────────── validation (Zod, sizes match the schema) ───────────────────────── */

const optStr = (max: number) => z.string().max(max).nullish();
const strArr = z.array(z.string()).default([]);
const isoDate = z.string().refine((s) => !Number.isNaN(new Date(s).getTime()), "invalid date");

const jobSchema = z.object({
  id: z.string().min(1).max(36),
  slug: z.string().optional(),
  title: z.string().min(1).max(150),
  department: z.string().max(80).default(""),
  location: z.string().max(120).default(""),
  jobType: z.string().max(20).default(""),
  workMode: z.string().max(20).default(""),
  experience: z.string().max(60).default(""),
  salaryRange: optStr(80),
  summary: z.string().max(500).default(""),
  description: z.string().default(""),
  responsibilities: strArr,
  requirements: strArr,
  skills: strArr,
  benefits: strArr,
  openings: z.number().int().default(1),
  deadline: z.string().nullish(),
  status: z.string().max(12).default("draft"),
  publishedAt: isoDate.nullish(),
  createdAt: isoDate.optional(),
  updatedAt: isoDate.optional(),
});

const applicationSchema = z.object({
  id: z.string().min(1).max(36),
  jobId: z.string().nullish(),
  jobTitle: z.string().max(150).default(""),
  fullName: z.string().max(100),
  email: z.string().max(254),
  phone: z.string().max(30),
  currentLocation: z.string().max(100).default(""),
  totalExperience: z.string().max(40).default(""),
  currentCompanyRole: z.string().max(150).default(""),
  noticePeriod: z.string().max(40).default(""),
  expectedCtc: z.string().max(40).default(""),
  currentCtc: optStr(40),
  linkedin: optStr(300),
  coverNote: z.string().nullish(),
  cv: z.object({
    storedName: z.string().min(1).max(80),
    originalName: z.string().max(120),
    mime: z.string().max(100),
    size: z.number().int().min(0),
  }),
  status: z.string().max(12).default("new"),
  ip: z.string().max(64).default(""),
  createdAt: isoDate.optional(),
  updatedAt: isoDate.optional(),
});

const packageSchema = z.object({
  token: z.string().min(1).max(64),
  productId: z.string().min(1).max(100),
  productName: z.string().max(150).default(""),
  version: z.string().max(30).default(""),
  fileName: z.string().max(255),
  storageFileName: z.string().optional(),
  storagePath: z.string().optional(),
  fileSizeBytes: z.number().min(0),
  uploadedAt: isoDate,
  downloadCount: z.number().int().min(0).default(0),
});

const sessionSchema = z.object({
  sessionToken: z.string().min(1).max(64),
  packageToken: z.string().min(1).max(64),
  productId: z.string().max(100),
  productName: z.string().max(150).default(""),
  version: z.string().max(30).default(""),
  customerName: z.string().max(150).default(""),
  customerEmail: z.string().max(254).default(""),
  customerPhone: optStr(30),
  customerAddress: z.string().nullish(),
  paymentId: optStr(100),
  amount: z.number().nullish(),
  downloadCount: z.number().int().min(0).default(0),
  createdAt: isoDate,
  expiresAt: z.number(),
});

const linkSchema = z.object({
  id: z.string().min(1).max(100),
  productId: z.string().max(100),
  productName: z.string().max(150).default(""),
  amount: z.number(),
  originalPrice: z.number().default(0),
  clientName: optStr(150),
  clientEmail: optStr(254),
  clientPhone: optStr(30),
  notes: z.string().nullish(),
  createdAt: isoDate,
  expiresAt: z.number().nullish(),
  active: z.boolean().default(true),
  totalPaidCount: z.number().int().min(0).default(0),
  url: z.string().max(255).default(""),
  isCustom: z.boolean().optional(),
});

const productSchema = z.object({
  id: z.string().min(1).max(100),
  name: z.string().max(150),
  tagline: z.string().max(300).default(""),
  url: z.string().max(300).default(""),
  localImg: z.string().max(300).default(""),
  badge: z.string().max(60).default(""),
  categoryName: z.string().max(100).default(""),
  categoryGroup: z.string().max(40).default(""),
  heroDesc: z.string().default(""),
  detailedDesc: z.string().default(""),
  techStack: z.array(z.unknown()).default([]),
  features: z.array(z.unknown()).default([]),
  whiteLabel: z.array(z.unknown()).default([]),
  sourceCodeOffer: z.record(z.unknown()).default({}),
  interactiveCapabilities: z.array(z.unknown()).default([]),
  faqs: z.array(z.unknown()).default([]),
  stats: z.array(z.unknown()).default([]),
  createdAt: isoDate.optional(),
});

const overrideSchema = z.object({
  fixedPrice: z.number(),
  originalPrice: z.number().default(0),
  discountPercentage: z.number().min(0).max(999).default(0),
  updatedAt: isoDate,
});

/** Validates every row; rejects are counted by reason (zod field path), never printed with values. */
function validateRows<S extends z.ZodTypeAny>(
  rows: unknown[],
  schema: S,
  r: TableReport,
  keyOf: (v: z.infer<S>) => string,
): z.infer<S>[] {
  const seen = new Set<string>();
  const out: z.infer<S>[] = [];
  r.read = rows.length;
  for (const row of rows) {
    const p = schema.safeParse(row);
    if (!p.success) {
      r.rejected++;
      const issue = p.error.issues[0];
      bump(r.rejectReasons, `${issue?.path.join(".") || "(row)"}:${issue?.code ?? "invalid"}`);
      continue;
    }
    const key = keyOf(p.data);
    if (seen.has(key)) {
      r.duplicatesInSource++;
      continue; // first occurrence wins; same key would be one row anyway
    }
    seen.add(key);
    out.push(p.data);
  }
  r.valid = out.length;
  return out;
}

const toDate = (s: string) => new Date(s);
const cleanNull = <T>(v: T | null | undefined) => (v === undefined ? null : v);
const baseName = (p: string) => basename(p.replace(/\\/g, "/"));
const json = (v: unknown) => v as Prisma.InputJsonValue;

/* ───────────────────────── backup (apply only) ───────────────────────── */

function backupStorage(): { dir: string; copied: number; excluded: { path: string; bytes: number }[] } {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const root = resolve(argValue("--backup-dir") || join(storageDir, "..", "json-import-backups"));
  const dest = join(root, stamp);
  mkdirSync(dest, { recursive: true });
  let copied = 0;
  const excluded: { path: string; bytes: number }[] = [];
  const hashes: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (resolve(full).startsWith(root)) continue; // never copy a backup into itself
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(storageDir, full);
      const size = statSync(full).size;
      if (size > MAX_BACKUP_FILE_BYTES || /\.zip$/i.test(entry.name)) {
        excluded.push({ path: rel, bytes: size });
        continue;
      }
      mkdirSync(join(dest, rel, ".."), { recursive: true });
      copyFileSync(full, join(dest, rel));
      hashes[rel] = sha256File(full);
      copied++;
    }
  };
  walk(storageDir);
  writeFileSync(
    join(dest, "BACKUP-MANIFEST.json"),
    JSON.stringify({ createdAt: new Date().toISOString(), copied, sha256: hashes, excludedLargeOrZip: excluded }, null, 2),
    "utf-8",
  );
  return { dir: dest, copied, excluded };
}

/* ───────────────────────── main ───────────────────────── */

async function main() {
  const env = getServerEnv();
  const dbName = assertAllowedDatabase(env.DATABASE_URL, env.DB_NAME);
  console.log(`[db:import] guard passed for database "${dbName}"`);
  console.log(`[db:import] mode: ${apply ? "APPLY (writes)" : "DRY-RUN (no writes)"}`);
  console.log(`[db:import] storage directory: ${storageDir}`);

  const hashesBefore = snapshotHashes();

  /* 1. read + validate */
  const jr = newReport("jobs", "careers/jobs.json");
  const jobs = validateRows(loadArray(SOURCE_FILES[0], jr), jobSchema, jr, (j) => j.id);

  const ar = newReport("applications", "careers/applications.json");
  const applications = validateRows(loadArray(SOURCE_FILES[1], ar), applicationSchema, ar, (a) => a.id);

  const pr = newReport("code_packages", "manifest.json");
  const packages = validateRows(loadArray(SOURCE_FILES[2], pr), packageSchema, pr, (p) => p.token);

  const sr = newReport("download_sessions", "sessions.json");
  const sessions = validateRows(loadArray(SOURCE_FILES[3], sr), sessionSchema, sr, (s) => s.sessionToken);

  const lr = newReport("payment_links", "payment_links.json");
  const links = validateRows(loadArray(SOURCE_FILES[4], lr), linkSchema, lr, (l) => l.id);

  const cr = newReport("custom_products", "custom_products.json");
  const products = validateRows(loadArray(SOURCE_FILES[5], cr), productSchema, cr, (p) => p.id);

  const or = newReport("product_price_overrides", "product_pricing.json");
  const overrideRaw = readJsonRead(SOURCE_FILES[6], or);
  const overrides: (z.infer<typeof overrideSchema> & { productId: string })[] = [];
  if (overrideRaw !== undefined) {
    if (typeof overrideRaw !== "object" || overrideRaw === null || Array.isArray(overrideRaw)) {
      or.fileState = "not-an-array";
    } else {
      const entries = Object.entries(overrideRaw as Record<string, unknown>);
      or.read = entries.length;
      for (const [productId, v] of entries) {
        const p = overrideSchema.safeParse(v);
        if (!p.success || !productId || productId.length > 100) {
          or.rejected++;
          bump(or.rejectReasons, p.success ? "productId:invalid" : `${p.error.issues[0]?.path.join(".") || "(row)"}:${p.error.issues[0]?.code}`);
          continue;
        }
        overrides.push({ ...p.data, productId });
      }
      or.valid = overrides.length;
    }
  }

  /* 2. transformations (report 6.5 step 5) */
  // jobs: slug backfill (replaces the old write-on-read), deadline -> DATE, empty strings kept
  const taken = new Set<string>();
  const needSlug: typeof jobs = [];
  for (const j of jobs) {
    if (typeof j.slug === "string" && isValidSlug(j.slug) && !taken.has(j.slug)) taken.add(j.slug);
    else needSlug.push(j);
  }
  for (const j of needSlug) {
    j.slug = uniqueSlug(slugify(j.title || ""), taken);
    taken.add(j.slug);
  }
  jr.notes["slugBackfilled"] = needSlug.length;
  const jobIds = new Set(jobs.map((j) => j.id));

  const jobRows: Prisma.JobCreateInput[] = jobs.map((j) => {
    let deadline: Date | null = null;
    if (j.deadline) {
      const d = new Date(`${j.deadline.slice(0, 10)}T00:00:00.000Z`);
      if (Number.isNaN(d.getTime())) bump(jr.notes, "deadlineUnparseableSetNull");
      else deadline = d;
    }
    return {
      id: j.id,
      slug: j.slug as string,
      title: j.title,
      department: j.department,
      location: j.location,
      jobType: j.jobType,
      workMode: j.workMode,
      experience: j.experience,
      salaryRange: cleanNull(j.salaryRange),
      summary: j.summary,
      description: j.description,
      responsibilities: json(j.responsibilities),
      requirements: json(j.requirements),
      skills: json(j.skills),
      benefits: json(j.benefits),
      openings: j.openings,
      deadline,
      status: j.status,
      publishedAt: j.publishedAt ? toDate(j.publishedAt) : null,
      ...(j.createdAt ? { createdAt: toDate(j.createdAt) } : {}),
      ...(j.updatedAt ? { updatedAt: toDate(j.updatedAt) } : {}),
    };
  });

  // packages: storagePath -> relative storageFileName, verify file on disk
  const packageRows = packages.map((p) => {
    const storageFileName = p.storageFileName || baseName(p.storagePath || p.fileName);
    if (!p.storageFileName && p.storagePath) bump(pr.notes, "storageFileNameDerivedFromPath");
    if (!existsSync(join(storageDir, storageFileName))) bump(pr.notes, "zipFileMissingOnDisk");
    return {
      token: p.token,
      productId: p.productId,
      productName: p.productName,
      version: p.version,
      fileName: p.fileName,
      storageFileName: storageFileName.slice(0, 300),
      fileSizeBytes: BigInt(Math.round(p.fileSizeBytes)),
      downloadCount: p.downloadCount,
      uploadedAt: toDate(p.uploadedAt),
    };
  });
  const packageTokens = new Set(packageRows.map((p) => p.token));

  // applications: flatten cv, orphan jobId -> null, verify CV on disk
  const applicationRows = applications.map((a) => {
    let jobId: string | null = a.jobId && jobIds.has(a.jobId) ? a.jobId : null;
    if (a.jobId && !jobId) bump(ar.notes, "orphanJobIdSetNull");
    if (!existsSync(join(careersDir, "cvs", a.cv.storedName))) bump(ar.notes, "cvFileMissingOnDisk");
    return {
      id: a.id,
      jobId,
      jobTitle: a.jobTitle,
      fullName: a.fullName,
      email: a.email,
      phone: a.phone,
      currentLocation: a.currentLocation,
      totalExperience: a.totalExperience,
      currentCompanyRole: a.currentCompanyRole,
      noticePeriod: a.noticePeriod,
      expectedCtc: a.expectedCtc,
      currentCtc: cleanNull(a.currentCtc),
      linkedin: cleanNull(a.linkedin),
      coverNote: cleanNull(a.coverNote),
      cvStoredName: a.cv.storedName,
      cvOriginalName: a.cv.originalName,
      cvMime: a.cv.mime,
      cvSize: a.cv.size,
      status: a.status,
      ip: a.ip,
      ...(a.createdAt ? { createdAt: toDate(a.createdAt) } : {}),
      ...(a.updatedAt ? { updatedAt: toDate(a.updatedAt) } : {}),
    };
  });

  // sessions: missing package -> latest package of the same (normalized) product, else stub package
  const latestByProduct = new Map<string, string>();
  for (const p of [...packageRows].sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime())) {
    const k = normalizeProductId(p.productId);
    if (!latestByProduct.has(k)) latestByProduct.set(k, p.token);
  }
  const stubPackages = new Map<string, (typeof packageRows)[number]>();
  const sessionRows = sessions.map((s) => {
    let packageToken = s.packageToken;
    if (!packageTokens.has(packageToken)) {
      const alt = latestByProduct.get(normalizeProductId(s.productId));
      if (alt) {
        packageToken = alt;
        bump(sr.notes, "missingPackageRemappedToLatestOfProduct");
      } else {
        if (!stubPackages.has(packageToken)) {
          stubPackages.set(packageToken, {
            token: packageToken,
            productId: s.productId || "unknown",
            productName: s.productName,
            version: s.version,
            fileName: "(missing)",
            storageFileName: "",
            fileSizeBytes: BigInt(0),
            downloadCount: 0,
            uploadedAt: toDate(s.createdAt),
          });
        }
        bump(sr.notes, "missingPackageStubCreated");
      }
    }
    return {
      sessionToken: s.sessionToken,
      packageToken,
      productId: s.productId,
      productName: s.productName,
      version: s.version,
      customerName: s.customerName,
      customerEmail: s.customerEmail,
      customerPhone: cleanNull(s.customerPhone),
      customerAddress: cleanNull(s.customerAddress),
      paymentId: cleanNull(s.paymentId),
      amount: s.amount == null ? null : Math.round(s.amount),
      downloadCount: s.downloadCount,
      createdAt: toDate(s.createdAt),
      expiresAt: new Date(s.expiresAt),
    };
  });
  // a stub shares code_packages, so it is part of that table's write set
  pr.notes["stubPackagesAdded"] = stubPackages.size;
  const allPackageRows = [...packageRows, ...stubPackages.values()];

  const linkRows = links.map((l) => {
    if (l.expiresAt != null && Number.isNaN(new Date(l.expiresAt).getTime())) bump(lr.notes, "expiresAtInvalidSetNull");
    return {
      id: l.id,
      productId: l.productId,
      productName: l.productName,
      amount: Math.round(l.amount),
      originalPrice: Math.round(l.originalPrice),
      clientName: cleanNull(l.clientName),
      clientEmail: cleanNull(l.clientEmail),
      clientPhone: cleanNull(l.clientPhone),
      notes: cleanNull(l.notes),
      createdAt: toDate(l.createdAt),
      expiresAt: l.expiresAt != null && !Number.isNaN(new Date(l.expiresAt).getTime()) ? new Date(l.expiresAt) : null,
      active: l.active,
      totalPaidCount: l.totalPaidCount,
      url: l.url,
      isCustom: l.isCustom ?? false,
    };
  });

  const productRows = products.map((p) => ({
    id: p.id,
    name: p.name,
    tagline: p.tagline,
    url: p.url,
    localImg: p.localImg,
    badge: p.badge,
    categoryName: p.categoryName,
    categoryGroup: p.categoryGroup,
    heroDesc: p.heroDesc,
    detailedDesc: p.detailedDesc,
    techStack: json(p.techStack),
    features: json(p.features),
    whiteLabel: json(p.whiteLabel),
    sourceCodeOffer: json(p.sourceCodeOffer),
    interactiveCapabilities: json(p.interactiveCapabilities),
    faqs: json(p.faqs),
    stats: json(p.stats),
    ...(p.createdAt ? { createdAt: toDate(p.createdAt) } : {}),
  }));

  const overrideRows = overrides.map((o) => ({
    productId: o.productId,
    fixedPrice: Math.round(o.fixedPrice),
    originalPrice: Math.round(o.originalPrice),
    discountPercentage: o.discountPercentage.toFixed(2),
    updatedAt: toDate(o.updatedAt),
  }));

  const plan: Record<TableName, number> = {
    jobs: jobRows.length,
    code_packages: allPackageRows.length,
    custom_products: productRows.length,
    product_price_overrides: overrideRows.length,
    payment_links: linkRows.length,
    applications: applicationRows.length,
    download_sessions: sessionRows.length,
  };

  /* 3. apply */
  if (apply) {
    // pre-flight: right database and tables present
    const [{ db }] = await prisma.$queryRaw<{ db: string }[]>`SELECT DATABASE() AS db`;
    if (db !== dbName) throw new Error("connected database name does not match the guard; aborting");
    try {
      await prisma.job.count();
      await prisma.payment.count();
    } catch {
      throw new Error("tables are missing; run `npm run db:migrate` first");
    }

    const backup = backupStorage();
    console.log(
      `[db:import] backup: ${backup.copied} file(s) copied to ${backup.dir}; ${backup.excluded.length} large/ZIP file(s) not copied:`,
    );
    for (const e of backup.excluded) console.log(`            - ${e.path} (${(e.bytes / 1048576).toFixed(1)} MB)`);

    const countExisting = async (keys: string[], find: (keys: string[]) => Promise<{ k: string }[]>) =>
      (await find(keys)).length;

    await prisma.$transaction(
      async (tx) => {
        // FK order: jobs, code_packages, custom_products, overrides, payment_links, applications, sessions
        const run = async <T extends { [k: string]: unknown }>(
          table: TableName,
          rows: T[],
          key: string,
          existing: (keys: string[]) => Promise<{ k: string }[]>,
          upsert: (row: T) => Promise<unknown>,
        ) => {
          const have = await countExisting(rows.map((r) => String(r[key])), existing);
          for (const row of rows) await upsert(row);
          report[table].updated = have;
          report[table].created = rows.length - have;
        };

        await run("jobs", jobRows as unknown as Record<string, unknown>[], "id",
          async (ids) => (await tx.job.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => ({ k: r.id })),
          (row) => tx.job.upsert({ where: { id: String(row.id) }, create: row as never, update: row as never }));

        await run("code_packages", allPackageRows, "token",
          async (ids) => (await tx.codePackage.findMany({ where: { token: { in: ids } }, select: { token: true } })).map((r) => ({ k: r.token })),
          (row) => tx.codePackage.upsert({ where: { token: row.token }, create: row, update: row }));

        await run("custom_products", productRows, "id",
          async (ids) => (await tx.customProduct.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => ({ k: r.id })),
          (row) => tx.customProduct.upsert({ where: { id: row.id }, create: row, update: row }));

        await run("product_price_overrides", overrideRows, "productId",
          async (ids) => (await tx.productPriceOverride.findMany({ where: { productId: { in: ids } }, select: { productId: true } })).map((r) => ({ k: r.productId })),
          (row) => tx.productPriceOverride.upsert({ where: { productId: row.productId }, create: row, update: row }));

        await run("payment_links", linkRows, "id",
          async (ids) => (await tx.paymentLink.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => ({ k: r.id })),
          (row) => tx.paymentLink.upsert({ where: { id: row.id }, create: row, update: row }));

        await run("applications", applicationRows, "id",
          async (ids) => (await tx.application.findMany({ where: { id: { in: ids } }, select: { id: true } })).map((r) => ({ k: r.id })),
          (row) => tx.application.upsert({ where: { id: row.id }, create: row, update: row }));

        await run("download_sessions", sessionRows, "sessionToken",
          async (ids) => (await tx.downloadSession.findMany({ where: { sessionToken: { in: ids } }, select: { sessionToken: true } })).map((r) => ({ k: r.sessionToken })),
          (row) => tx.downloadSession.upsert({ where: { sessionToken: row.sessionToken }, create: row, update: row }));
      },
      { timeout: 10 * 60 * 1000, maxWait: 30 * 1000 },
    );

    report.jobs.dbCount = await prisma.job.count();
    report.code_packages.dbCount = await prisma.codePackage.count();
    report.custom_products.dbCount = await prisma.customProduct.count();
    report.product_price_overrides.dbCount = await prisma.productPriceOverride.count();
    report.payment_links.dbCount = await prisma.paymentLink.count();
    report.applications.dbCount = await prisma.application.count();
    report.download_sessions.dbCount = await prisma.downloadSession.count();
  }

  /* 4. source files must be unchanged */
  const hashesAfter = snapshotHashes();
  const changed = Object.keys(hashesBefore).filter((k) => hashesBefore[k] !== hashesAfter[k]);
  if (changed.length) throw new Error(`source JSON changed during the run: ${changed.length} file(s)`);

  /* 5. report (counts only) */
  console.log(`[db:import] skipped stray *.corrupt-*/*.tmp-* files: ${countSkippedArtifacts()}`);
  console.log(`[db:import] source JSON files unchanged (sha256 compared before/after): ${Object.keys(hashesBefore).length} file(s)`);
  console.log("[db:import] report (counts only, no row values):");
  const order: TableName[] = [
    "jobs",
    "code_packages",
    "custom_products",
    "product_price_overrides",
    "payment_links",
    "applications",
    "download_sessions",
  ];
  for (const t of order) {
    const r = report[t];
    console.log(
      `  ${t.padEnd(24)} file=${r.file} [${r.fileState}] read=${r.read} valid=${r.valid} rejected=${r.rejected} sourceDuplicates=${r.duplicatesInSource} toWrite=${plan[t]}` +
        (apply ? ` created=${r.created} updated=${r.updated} dbCount=${r.dbCount}` : ""),
    );
    if (Object.keys(r.rejectReasons).length) console.log(`      rejects: ${JSON.stringify(r.rejectReasons)}`);
    if (Object.keys(r.notes).length) console.log(`      notes:   ${JSON.stringify(r.notes)}`);
  }
  const missing = order.filter((t) => report[t].fileState === "missing").map((t) => report[t].file);
  console.log(`[db:import] missing source files: ${missing.length ? missing.join(", ") : "none"}`);
  console.log(
    apply ? "[db:import] apply finished." : "[db:import] dry-run finished: nothing written, no backup created. Use --apply to import.",
  );
}

main()
  .catch((e) => {
    // Prisma errors can embed query values; print only the class and code.
    const code = (e as { code?: string })?.code;
    const name = (e as Error)?.name ?? "Error";
    const safe = /^(DB guard|Invalid server environment|tables are missing|connected database|source JSON)/.test(String((e as Error)?.message))
      ? (e as Error).message
      : `${name}${code ? ` (${code})` : ""}`;
    console.error(`[db:import] FAILED: ${safe}`);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma().catch(() => undefined));
