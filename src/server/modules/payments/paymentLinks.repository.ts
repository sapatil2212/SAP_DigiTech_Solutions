import { randomBytes } from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma";
import {
  DEFAULT_PRODUCT_PAYMENT_CONFIGS,
  normalizeProductId,
  type PaymentLink,
} from "../../storageManager";
import { isPublicLink, toLink, toOverride } from "./paymentLinks.mapper";

const MAX_CODE_RETRIES = 5;

/** Newest first, like the JSON list (links were unshifted). */
export async function listAllLinks(): Promise<PaymentLink[]> {
  const rows = await prisma.paymentLink.findMany({ orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
  return rows.map(toLink);
}

/**
 * Explicit, idempotent seeding of the canonical public storefront links (replaces the old
 * create-on-read behaviour). Existing links are never overwritten (`update: {}`), except that
 * public links are re-synced to their price override, as listPaymentLinks used to do.
 */
export async function seedDefaultPaymentLinks(): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const links = await tx.paymentLink.findMany();
    const overrides: Record<string, ReturnType<typeof toOverride>> = {};
    for (const r of await tx.productPriceOverride.findMany()) overrides[r.productId] = toOverride(r);

    for (const def of DEFAULT_PRODUCT_PAYMENT_CONFIGS) {
      const canonicalDefId = normalizeProductId(def.id);
      const existing = links.find(
        (l) =>
          isPublicLink(l) && (l.id.toLowerCase() === def.id.toLowerCase() || normalizeProductId(l.id) === canonicalDefId),
      );
      if (existing) continue;
      const override = overrides[canonicalDefId] || overrides[def.id.toLowerCase()];
      await tx.paymentLink.upsert({
        where: { id: def.id },
        create: {
          id: def.id,
          productId: def.id,
          productName: def.name,
          amount: override ? override.fixedPrice : def.amount,
          originalPrice: override ? override.originalPrice : def.originalPrice,
          clientName: "Public Storefront",
          notes: def.notes,
          createdAt: new Date(),
          expiresAt: null,
          active: true,
          totalPaidCount: 0,
          url: `/pay/${def.id}`,
          isCustom: false,
        },
        update: {},
      });
    }

    // Keep every public link in step with its override (covers drift from manual edits/imports).
    for (const link of links) {
      if (!isPublicLink(link)) continue;
      const key = link.productId || link.id;
      const override = overrides[normalizeProductId(key)] || overrides[key.toLowerCase()];
      if (override && (link.amount !== override.fixedPrice || link.originalPrice !== override.originalPrice)) {
        await tx.paymentLink.update({
          where: { id: link.id },
          data: { amount: override.fixedPrice, originalPrice: override.originalPrice },
        });
      }
    }
  });
}

let seeded: Promise<void> | undefined;
/** Runs the seed once per process (first API use); a failure is retried on the next call. */
export function ensureSeeded(): Promise<void> {
  if (!seeded) {
    seeded = seedDefaultPaymentLinks().catch((err) => {
      seeded = undefined;
      throw err;
    });
  }
  return seeded;
}

export async function createLink(params: {
  productId: string;
  productName: string;
  amount: number;
  originalPrice?: number;
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  notes?: string;
  validityDays?: number | null;
}): Promise<PaymentLink> {
  const amount = Math.round(Number(params.amount));
  if (!Number.isFinite(amount)) throw new Error("Amount must be a valid number");
  const originalPrice = Math.round(Number(params.originalPrice) || amount * 3);
  const slug = params.productId.slice(0, 3).toUpperCase();
  const expiresAt = params.validityDays ? new Date(Date.now() + params.validityDays * 24 * 60 * 60 * 1000) : null;

  for (let attempt = 0; ; attempt++) {
    const id = `PAY-${slug}-${randomBytes(3).toString("hex").toUpperCase()}`;
    try {
      const row = await prisma.paymentLink.create({
        data: {
          id,
          productId: params.productId,
          productName: params.productName,
          amount,
          originalPrice,
          clientName: params.clientName?.trim() || "Private Client",
          clientEmail: params.clientEmail?.trim() || "",
          clientPhone: params.clientPhone?.trim() || "",
          notes: params.notes?.trim() || "Full Commercial Source Code License",
          createdAt: new Date(),
          expiresAt,
          active: true,
          totalPaidCount: 0,
          url: `/pay/${id}`,
          isCustom: true,
        },
      });
      return toLink(row);
    } catch (e) {
      if (attempt < MAX_CODE_RETRIES && e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") continue;
      throw e;
    }
  }
}

/** Resolve a link by id or product id, with the price override applied to public links. */
export async function getLinkById(id: string): Promise<PaymentLink | null> {
  const [links, overrideRows] = await Promise.all([listAllLinks(), prisma.productPriceOverride.findMany()]);
  const overrides: Record<string, ReturnType<typeof toOverride>> = {};
  for (const r of overrideRows) overrides[r.productId] = toOverride(r);

  const lower = id.toLowerCase().trim();
  const normalized = normalizeProductId(lower);

  let found =
    links.find(
      (l) => l.id.toLowerCase() === lower || l.id.toLowerCase() === normalized || normalizeProductId(l.id) === normalized,
    ) || null;
  if (!found) {
    found =
      links.find(
        (l) =>
          (!l.isCustom || l.clientName === "Public Storefront") &&
          (normalizeProductId(l.productId) === normalized || l.productId.toLowerCase() === lower),
      ) || null;
  }
  if (!found) {
    found =
      links.find((l) => normalizeProductId(l.productId) === normalized || l.productId.toLowerCase() === lower) || null;
  }

  const targetId = found ? normalizeProductId(found.productId) : normalized;
  const ov = overrides[targetId] || overrides[lower] || (found ? overrides[found.productId.toLowerCase()] : undefined);

  if (!found) {
    const defaultDef = DEFAULT_PRODUCT_PAYMENT_CONFIGS.find(
      (d) => normalizeProductId(d.id) === normalized || d.id.toLowerCase() === lower,
    );
    return {
      id: normalized,
      productId: normalized,
      productName: defaultDef ? defaultDef.name : normalized === "whatsapp-crm" ? "WhatsApp CRM" : normalized,
      amount: ov ? ov.fixedPrice : defaultDef ? defaultDef.amount : 1999,
      originalPrice: ov ? ov.originalPrice : defaultDef ? defaultDef.originalPrice : 49999,
      clientName: "Public Storefront",
      notes: defaultDef?.notes || "Full Commercial Source Code License",
      createdAt: new Date().toISOString(),
      expiresAt: null,
      active: true,
      totalPaidCount: 0,
      url: `/pay/${normalized}`,
      isCustom: false,
    };
  }

  if ((!found.isCustom || found.clientName === "Public Storefront") && ov) {
    return { ...found, amount: ov.fixedPrice, originalPrice: ov.originalPrice };
  }
  return found;
}

export async function deleteLink(id: string): Promise<boolean> {
  const { count } = await prisma.paymentLink.deleteMany({ where: { id } });
  return count > 0;
}

/** Atomic `totalPaidCount + 1` on the first link matching the id or product id (newest first). */
export async function incrementPaidCount(
  linkIdOrProductId: string,
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<void> {
  const key = linkIdOrProductId.toLowerCase();
  const links = await db.paymentLink.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
    select: { id: true, productId: true },
  });
  const link = links.find((l) => l.id.toLowerCase() === key || l.productId.toLowerCase() === key);
  if (!link) return;
  await db.paymentLink.updateMany({ where: { id: link.id }, data: { totalPaidCount: { increment: 1 } } });
}
