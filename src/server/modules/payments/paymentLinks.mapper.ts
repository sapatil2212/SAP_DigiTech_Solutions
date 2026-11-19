import type { PaymentLink as LinkRow, ProductPriceOverride as OverrideRow } from "@prisma/client";
import type { PaymentLink, ProductPriceOverride } from "../../storageManager";

/** Public storefront links are the canonical per-product links (not private client links). */
export function isPublicLink(l: { isCustom: boolean; clientName?: string | null }): boolean {
  return !l.isCustom || l.clientName === "Public Storefront";
}

/** Row -> the exact shape the JSON store used to return (optional fields omitted when null). */
export function toLink(row: LinkRow): PaymentLink {
  return {
    id: row.id,
    productId: row.productId,
    productName: row.productName,
    amount: row.amount,
    originalPrice: row.originalPrice,
    ...(row.clientName !== null ? { clientName: row.clientName } : {}),
    ...(row.clientEmail !== null ? { clientEmail: row.clientEmail } : {}),
    ...(row.clientPhone !== null ? { clientPhone: row.clientPhone } : {}),
    ...(row.notes !== null ? { notes: row.notes } : {}),
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt ? row.expiresAt.getTime() : null,
    active: row.active,
    totalPaidCount: row.totalPaidCount,
    url: row.url,
    isCustom: row.isCustom,
  };
}

/** Row -> override JSON; Decimal discount returned as a plain number. */
export function toOverride(row: OverrideRow): ProductPriceOverride {
  return {
    productId: row.productId,
    fixedPrice: row.fixedPrice,
    originalPrice: row.originalPrice,
    discountPercentage: Number(row.discountPercentage),
    updatedAt: row.updatedAt.toISOString(),
  };
}
