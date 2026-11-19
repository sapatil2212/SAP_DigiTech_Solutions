import { Prisma, type DownloadSession as SessionRow } from "@prisma/client";
import { prisma } from "../../database/prisma";
import type { DownloadSession } from "../../storageManager";

type Db = Prisma.TransactionClient | typeof prisma;

/** Remote DB over TLS: allow slow connection acquisition (pool of 5) before a transaction starts. */
export const TX_OPTIONS = { maxWait: 10_000, timeout: 15_000 } as const;

/** Row to the same JSON shape sessions.json had (`expiresAt` as epoch ms, optional fields omitted). */
export function toSession(row: SessionRow): DownloadSession {
  return {
    sessionToken: row.sessionToken,
    packageToken: row.packageToken,
    productId: row.productId,
    productName: row.productName,
    version: row.version,
    customerName: row.customerName,
    customerEmail: row.customerEmail,
    ...(row.customerPhone != null ? { customerPhone: row.customerPhone } : {}),
    ...(row.customerAddress != null ? { customerAddress: row.customerAddress } : {}),
    ...(row.paymentId != null ? { paymentId: row.paymentId } : {}),
    ...(row.amount != null ? { amount: row.amount } : {}),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.getTime(),
    downloadCount: row.downloadCount,
  };
}

/** Oldest first, like the append-only sessions.json. */
export async function listSessions(): Promise<DownloadSession[]> {
  const rows = await prisma.downloadSession.findMany({ orderBy: [{ createdAt: "asc" }, { sessionToken: "asc" }] });
  return rows.map(toSession);
}

export async function getSession(sessionToken: string): Promise<DownloadSession | null> {
  const row = await prisma.downloadSession.findUnique({ where: { sessionToken } });
  return row ? toSession(row) : null;
}

export async function createSessionRow(
  data: {
    sessionToken: string;
    packageToken: string;
    productId: string;
    productName: string;
    version: string;
    customerName: string;
    customerEmail: string;
    customerPhone?: string | null;
    customerAddress?: string | null;
    paymentId?: string | null;
    amount?: number | null;
    downloadCount?: number;
    expiresAt: Date;
  },
  db: Db = prisma,
): Promise<DownloadSession> {
  const row = await db.downloadSession.create({ data: { ...data, createdAt: new Date() } });
  return toSession(row);
}

/**
 * Session download + package download in one transaction, both atomic `{ increment: 1 }`.
 * Returns false when the session does not exist.
 */
export async function recordDownload(sessionToken: string): Promise<boolean> {
  try {
    return await prisma.$transaction(async (tx) => {
      const session = await tx.downloadSession.update({
        where: { sessionToken },
        data: { downloadCount: { increment: 1 } },
        select: { packageToken: true },
      });
      await tx.codePackage.updateMany({ where: { token: session.packageToken }, data: { downloadCount: { increment: 1 } } });
      return true;
    }, TX_OPTIONS);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2025") return false;
    throw e;
  }
}
