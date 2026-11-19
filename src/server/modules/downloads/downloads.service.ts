import { existsSync } from "fs";
import { writeFile, unlink } from "fs/promises";
import crypto from "crypto";
import { Prisma } from "@prisma/client";
import {
  formatBytes,
  generateProductZipBundle,
  normalizeProductId,
  type CodePackage,
  type DownloadSession,
  type SessionInspection,
} from "../../storageManager";
import {
  createPackageRow,
  deletePackageRow,
  getLatestPackageForProduct,
  getPackageByToken,
  updatePackageSize,
} from "../packages/packages.repository";
import { resolveStoragePath, sanitizeFileNamePart } from "../packages/storageFiles";
import { createSessionRow, getSession } from "./sessions.repository";

export interface SessionParams {
  productId: string;
  productName: string;
  customerName: string;
  customerEmail: string;
  customerPhone?: string;
  customerAddress?: string;
  paymentId?: string;
  amount?: number;
  validityMinutes?: number;
}

/** Saves an uploaded package: file on disk first, then the metadata row (file removed if that fails). */
export async function savePackage({
  buffer,
  originalFileName,
  productId,
  productName,
  version = "v1.0.0",
}: {
  buffer: Buffer;
  originalFileName: string;
  productId: string;
  productName: string;
  version?: string;
}): Promise<CodePackage> {
  const token = crypto.randomBytes(16).toString("hex");
  const storageFileName = `${sanitizeFileNamePart(productId)}_${token}_${sanitizeFileNamePart(originalFileName)}`.slice(0, 300);
  const filePath = resolveStoragePath(storageFileName);
  if (!filePath) throw new Error("Invalid storage file name");

  await writeFile(filePath, buffer);
  try {
    const pkg = await createPackageRow({
      token,
      productId,
      productName,
      version,
      fileName: originalFileName,
      storageFileName,
      fileSizeBytes: buffer.length,
    });
    console.log(`📦 Code package saved for ${productName} (Token: ${token}, Size: ${formatBytes(buffer.length)})`);
    return pkg;
  } catch (err) {
    await unlink(filePath).catch(() => undefined);
    throw err;
  }
}

/** Deletes the package row (sessions cascade) and its file. Returns false when it does not exist. */
export async function deletePackage(token: string): Promise<boolean> {
  const pkg = await deletePackageRow(token);
  if (!pkg) return false;
  const filePath = resolveStoragePath(pkg.storageFileName);
  if (filePath) {
    try {
      await unlink(filePath);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error("Failed to delete package file from disk:", (err as Error).name);
      }
    }
  }
  return true;
}

/**
 * Finds the latest package for the product. When none exists, or its file is gone from disk,
 * a complete source bundle is generated (file on disk, relative name in the DB).
 */
export async function ensurePackageFor(params: SessionParams): Promise<CodePackage> {
  const existing = await getLatestPackageForProduct(params.productId);
  if (existing) {
    const p = resolveStoragePath(existing.storageFileName);
    if (p && existsSync(p)) return existing;
  }

  const normId = normalizeProductId(params.productId);
  const zip = generateProductZipBundle({
    productId: normId,
    productName: params.productName || params.productId,
    customerName: params.customerName,
    customerEmail: params.customerEmail,
    customerPhone: params.customerPhone,
    customerAddress: params.customerAddress,
    paymentId: params.paymentId || "DIRECT_CHECKOUT",
  });
  const archiveFileName = sanitizeFileNamePart(`${normId}-v1.0.0-src.zip`);
  const archivePath = resolveStoragePath(archiveFileName);
  if (!archivePath) throw new Error("Invalid storage file name");
  await writeFile(archivePath, zip);

  return createPackageRow({
    token: crypto.randomBytes(16).toString("hex"),
    productId: normId,
    productName: (params.productName || normId).slice(0, 150),
    version: "v1.0.0",
    fileName: archiveFileName,
    storageFileName: archiveFileName,
    fileSizeBytes: zip.length,
  });
}

/** Creates a time-bound download session (5 minutes by default). */
export async function createDownloadSession(params: SessionParams): Promise<DownloadSession> {
  const pkg = await ensurePackageFor(params);
  return createSessionRow({
    sessionToken: crypto.randomBytes(16).toString("hex"),
    packageToken: pkg.token,
    productId: params.productId.slice(0, 100),
    productName: (pkg.productName || params.productName).slice(0, 150),
    version: pkg.version || "v1.0.0",
    customerName: params.customerName.slice(0, 150),
    customerEmail: params.customerEmail.slice(0, 254),
    customerPhone: params.customerPhone?.slice(0, 30),
    customerAddress: params.customerAddress,
    paymentId: params.paymentId?.slice(0, 100),
    amount: params.amount,
    expiresAt: new Date(Date.now() + (params.validityMinutes ?? 5) * 60 * 1000),
  });
}

/**
 * Inspects a token: an expiring session, or a master package token (which gets an auto-provisioned
 * 5-minute admin session, as before).
 */
export async function inspectToken(token: string): Promise<SessionInspection | null> {
  let session = await getSession(token);

  if (!session) {
    const pkg = await getPackageByToken(token);
    if (!pkg) return null;
    try {
      session = await createSessionRow({
        sessionToken: token,
        packageToken: pkg.token,
        productId: pkg.productId,
        productName: pkg.productName,
        version: pkg.version,
        customerName: "Admin User",
        customerEmail: "admin@sapdigitechsolutions.in",
        downloadCount: pkg.downloadCount,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
      });
    } catch (e) {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
      session = await getSession(token); // created concurrently
      if (!session) return null;
    }
  }

  let pkg = await getPackageByToken(session.packageToken);
  if (!pkg) return null;

  // File missing on disk: auto-heal with a full bundle at the stored (relative) name.
  const filePath = resolveStoragePath(pkg.storageFileName);
  if (filePath && !existsSync(filePath)) {
    const zip = generateProductZipBundle({
      productId: pkg.productId,
      productName: pkg.productName,
      customerName: session.customerName,
      customerEmail: session.customerEmail,
      customerPhone: session.customerPhone,
      customerAddress: session.customerAddress,
      paymentId: session.paymentId || "FULFILLMENT",
    });
    await writeFile(filePath, zip);
    await updatePackageSize(pkg.token, zip.length);
    pkg = { ...pkg, fileSizeBytes: zip.length, fileSizeFormatted: formatBytes(zip.length) };
  }

  const remainingMs = session.expiresAt - Date.now();
  const remainingSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const minutes = Math.floor(remainingSeconds / 60);
  const seconds = remainingSeconds % 60;
  return {
    session,
    pkg,
    isExpired: remainingMs <= 0,
    remainingSeconds,
    remainingFormatted: `${minutes.toString().padStart(2, "0")}:${seconds.toString().padStart(2, "0")}`,
  };
}
