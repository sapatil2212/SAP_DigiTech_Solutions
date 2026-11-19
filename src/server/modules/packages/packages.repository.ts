import type { CodePackage as PackageRow, Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma";
import { formatBytes, normalizeProductId, type CodePackage } from "../../storageManager";
import { resolveStoragePath } from "./storageFiles";

type Db = Prisma.TransactionClient | typeof prisma;

/** Row to the same JSON shape the manifest had. `storagePath` is rebuilt from the relative name. */
export function toPackage(row: PackageRow): CodePackage {
  const size = Number(row.fileSizeBytes);
  return {
    token: row.token,
    productId: row.productId,
    productName: row.productName,
    version: row.version,
    fileName: row.fileName,
    fileSizeBytes: size,
    fileSizeFormatted: formatBytes(size),
    storageFileName: row.storageFileName,
    storagePath: resolveStoragePath(row.storageFileName) ?? "",
    uploadedAt: row.uploadedAt.toISOString(),
    downloadCount: row.downloadCount,
    downloadUrl: `/api/download/${row.token}`,
    customerPageUrl: `/download/${row.token}`,
  };
}

/** Newest upload first, like the manifest sort. */
export async function listPackages(): Promise<CodePackage[]> {
  const rows = await prisma.codePackage.findMany({ orderBy: [{ uploadedAt: "desc" }, { token: "asc" }] });
  return rows.map(toPackage);
}

export async function getPackageByToken(token: string): Promise<CodePackage | null> {
  const row = await prisma.codePackage.findUnique({ where: { token } });
  return row ? toPackage(row) : null;
}

/** Latest package for a product id, with alias normalization (same matching rules as before). */
export async function getLatestPackageForProduct(productId: string): Promise<CodePackage | null> {
  const lower = productId.toLowerCase().trim();
  const normalized = normalizeProductId(productId);
  const rows = await prisma.codePackage.findMany({ orderBy: [{ uploadedAt: "desc" }, { token: "asc" }] });
  const found = rows.find(
    (p) =>
      p.productId.toLowerCase() === lower ||
      p.productId.toLowerCase() === normalized ||
      normalizeProductId(p.productId) === normalized,
  );
  return found ? toPackage(found) : null;
}

export async function createPackageRow(data: {
  token: string;
  productId: string;
  productName: string;
  version: string;
  fileName: string;
  storageFileName: string;
  fileSizeBytes: number;
}): Promise<CodePackage> {
  const row = await prisma.codePackage.create({
    data: { ...data, fileSizeBytes: BigInt(data.fileSizeBytes), uploadedAt: new Date() },
  });
  return toPackage(row);
}

export async function updatePackageSize(token: string, fileSizeBytes: number): Promise<void> {
  await prisma.codePackage.updateMany({ where: { token }, data: { fileSizeBytes: BigInt(fileSizeBytes) } });
}

/** Atomic `downloadCount + 1`. Returns false when the package does not exist. */
export async function incrementDownloads(token: string, db: Db = prisma): Promise<boolean> {
  const { count } = await db.codePackage.updateMany({ where: { token }, data: { downloadCount: { increment: 1 } } });
  return count > 0;
}

/** Deletes the row (download sessions cascade) and returns the deleted package, or null. */
export async function deletePackageRow(token: string): Promise<CodePackage | null> {
  const row = await prisma.codePackage.findUnique({ where: { token } });
  if (!row) return null;
  const { count } = await prisma.codePackage.deleteMany({ where: { token } });
  return count > 0 ? toPackage(row) : null;
}
