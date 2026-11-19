import { Prisma, type CustomProduct as ProductRow } from "@prisma/client";
import { prisma } from "../../database/prisma";
import {
  DEFAULT_PRODUCT_PAYMENT_CONFIGS,
  normalizeProductId,
  type CustomProductDetail,
  type ProductPriceOverride,
} from "../../storageManager";
import { isPublicLink, toOverride } from "../payments/paymentLinks.mapper";

type Tx = Prisma.TransactionClient;

const json = (v: unknown) => v as Prisma.InputJsonValue;

/** Row -> the exact shape the JSON store used to return. */
function toProduct(row: ProductRow): CustomProductDetail {
  return {
    id: row.id,
    name: row.name,
    tagline: row.tagline,
    url: row.url,
    localImg: row.localImg,
    badge: row.badge,
    categoryName: row.categoryName,
    categoryGroup: row.categoryGroup as CustomProductDetail["categoryGroup"],
    heroDesc: row.heroDesc,
    detailedDesc: row.detailedDesc,
    techStack: row.techStack as CustomProductDetail["techStack"],
    features: row.features as CustomProductDetail["features"],
    whiteLabel: row.whiteLabel as CustomProductDetail["whiteLabel"],
    sourceCodeOffer: row.sourceCodeOffer as CustomProductDetail["sourceCodeOffer"],
    interactiveCapabilities: row.interactiveCapabilities as CustomProductDetail["interactiveCapabilities"],
    faqs: row.faqs as CustomProductDetail["faqs"],
    stats: row.stats as CustomProductDetail["stats"],
    createdAt: row.createdAt.toISOString(),
    isCustom: true,
  };
}

function productData(p: CustomProductDetail) {
  return {
    name: p.name,
    tagline: p.tagline,
    url: p.url,
    localImg: p.localImg,
    badge: p.badge,
    categoryName: p.categoryName,
    categoryGroup: p.categoryGroup,
    heroDesc: p.heroDesc,
    detailedDesc: p.detailedDesc,
    techStack: json(p.techStack ?? []),
    features: json(p.features ?? []),
    whiteLabel: json(p.whiteLabel ?? []),
    sourceCodeOffer: json(p.sourceCodeOffer ?? {}),
    interactiveCapabilities: json(p.interactiveCapabilities ?? []),
    faqs: json(p.faqs ?? []),
    stats: json(p.stats ?? []),
  };
}

export async function listCustomProducts(): Promise<CustomProductDetail[]> {
  const rows = await prisma.customProduct.findMany({ orderBy: [{ createdAt: "desc" }, { id: "asc" }] });
  return rows.map(toProduct);
}

/** Upsert the product and make sure its public storefront link exists, in one transaction. */
export async function saveCustomProduct(product: CustomProductDetail): Promise<CustomProductDetail> {
  const id = product.id.toLowerCase().trim().replace(/[^a-z0-9_-]/g, "");
  const normalized: CustomProductDetail = { ...product, id, name: product.name.trim() };
  const data = productData(normalized);
  return prisma.$transaction(async (tx) => {
    const row = await tx.customProduct.upsert({
      where: { id },
      create: { id, ...data },
      update: data,
    });
    // update: {} keeps an existing link (and its totalPaidCount) untouched; idempotent.
    await tx.paymentLink.upsert({
      where: { id },
      create: {
        id,
        productId: id,
        productName: normalized.name,
        amount: Math.round(normalized.sourceCodeOffer?.fixedPrice || 1999),
        originalPrice: Math.round(normalized.sourceCodeOffer?.originalPrice || 49999),
        clientName: "Public Storefront",
        notes: `Full Commercial Source Code — ${normalized.name}`,
        createdAt: new Date(),
        expiresAt: null,
        active: true,
        totalPaidCount: 0,
        url: `/pay/${id}`,
        isCustom: false,
      },
      update: {},
    });
    return toProduct(row);
  });
}

export async function deleteCustomProduct(id: string): Promise<boolean> {
  const { count } = await prisma.customProduct.deleteMany({ where: { id: id.toLowerCase().trim() } });
  return count > 0;
}

/* ───────────────────────── Price overrides ───────────────────────── */

export async function listOverrides(client: Tx | typeof prisma = prisma): Promise<Record<string, ProductPriceOverride>> {
  const rows = await client.productPriceOverride.findMany();
  const out: Record<string, ProductPriceOverride> = {};
  for (const r of rows) out[r.productId] = toOverride(r);
  return out;
}

function aliasIds(canonicalId: string, rawId: string): string[] {
  const ids = [canonicalId, rawId];
  if (canonicalId === "whatsapp-crm") ids.push("chatnexgen", "whatsappcrm", "whatsapp");
  return [...new Set(ids)];
}

/**
 * Save the override (canonical id, raw id and WhatsApp aliases), sync public payment links and the
 * custom product's offer, all in one transaction so prices can never diverge.
 */
export async function saveOverride(params: {
  productId: string;
  fixedPrice: number;
  originalPrice?: number;
  discountPercentage?: number;
}): Promise<ProductPriceOverride> {
  const rawId = params.productId.toLowerCase().trim();
  const canonicalId = normalizeProductId(rawId);
  const fixed = Math.max(1, Math.round(Number(params.fixedPrice) || 1999));
  const original = Math.max(fixed, Math.round(Number(params.originalPrice) || Math.max(fixed * 10, 49999)));
  const discount =
    params.discountPercentage !== undefined
      ? Math.max(1, Math.min(99, Math.round(Number(params.discountPercentage))))
      : Math.max(1, Math.min(99, Math.round(((original - fixed) / original) * 100)));
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    for (const id of aliasIds(canonicalId, rawId)) {
      const data = { fixedPrice: fixed, originalPrice: original, discountPercentage: discount, updatedAt: now };
      await tx.productPriceOverride.upsert({ where: { productId: id }, create: { productId: id, ...data }, update: data });
    }

    // 1. Public payment links
    const links = await tx.paymentLink.findMany();
    let foundCanonicalLink = false;
    for (const link of links) {
      const matches =
        (normalizeProductId(link.productId) === canonicalId ||
          normalizeProductId(link.id) === canonicalId ||
          link.productId.toLowerCase() === rawId ||
          link.id.toLowerCase() === rawId) &&
        isPublicLink(link);
      if (!matches) continue;
      await tx.paymentLink.update({ where: { id: link.id }, data: { amount: fixed, originalPrice: original } });
      if (link.id.toLowerCase() === canonicalId) foundCanonicalLink = true;
    }
    if (!foundCanonicalLink) {
      await tx.paymentLink.upsert({
        where: { id: canonicalId },
        create: {
          id: canonicalId,
          productId: canonicalId,
          productName: canonicalId === "whatsapp-crm" ? "WhatsApp CRM" : canonicalId,
          amount: fixed,
          originalPrice: original,
          clientName: "Public Storefront",
          notes: "Full Commercial Source Code License",
          createdAt: now,
          expiresAt: null,
          active: true,
          totalPaidCount: 0,
          url: `/pay/${canonicalId}`,
          isCustom: false,
        },
        update: {},
      });
    }

    // 2. Custom product offer
    const customs = await tx.customProduct.findMany();
    for (const cp of customs) {
      if (normalizeProductId(cp.id) !== canonicalId && cp.id.toLowerCase() !== rawId) continue;
      const offer = { ...((cp.sourceCodeOffer as Record<string, unknown> | null) ?? {}) };
      offer.fixedPrice = fixed;
      offer.originalPrice = original;
      offer.discountPercentage = discount;
      await tx.customProduct.update({ where: { id: cp.id }, data: { sourceCodeOffer: json(offer) } });
    }
  });

  return {
    productId: canonicalId,
    fixedPrice: fixed,
    originalPrice: original,
    discountPercentage: discount,
    updatedAt: now.toISOString(),
  };
}

/** Remove the override (and aliases) and revert public links to the default config, in one transaction. */
export async function deleteOverride(productId: string): Promise<boolean> {
  const rawId = productId.toLowerCase().trim();
  const canonicalId = normalizeProductId(rawId);
  const targets =
    canonicalId === "whatsapp-crm" ? ["whatsapp-crm", "chatnexgen", "whatsappcrm", "whatsapp"] : [canonicalId, rawId];
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.productPriceOverride.deleteMany({ where: { productId: { in: [...new Set(targets)] } } });
    if (count === 0) return false;
    const defaultDef = DEFAULT_PRODUCT_PAYMENT_CONFIGS.find((d) => normalizeProductId(d.id) === canonicalId);
    if (defaultDef) {
      const links = await tx.paymentLink.findMany();
      for (const link of links) {
        if (
          (normalizeProductId(link.productId) === canonicalId || normalizeProductId(link.id) === canonicalId) &&
          isPublicLink(link)
        ) {
          await tx.paymentLink.update({
            where: { id: link.id },
            data: { amount: defaultDef.amount, originalPrice: defaultDef.originalPrice },
          });
        }
      }
    }
    return true;
  });
}
