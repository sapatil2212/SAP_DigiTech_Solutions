import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma";
import type { DownloadSession } from "../../storageManager";
import { createDownloadSession, ensurePackageFor } from "../downloads/downloads.service";
import { createSessionRow, getSession, TX_OPTIONS } from "../downloads/sessions.repository";
import { ensureSeeded, getLinkById, incrementPaidCount } from "./paymentLinks.repository";
import {
  createRazorpayOrder,
  getRazorpayCredentials,
  isValidOrderId,
  isValidPaymentId,
  verifyCheckoutSignature,
  verifyPayment,
  type CreateOrder,
  type FetchPayment,
} from "./razorpay.service";

export interface CompletePaymentInput {
  paymentId?: unknown;
  orderId?: unknown;
  signature?: unknown;
  productId?: unknown;
  productName?: unknown;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerAddress: string;
  linkId?: unknown;
}

export interface CreateOrderInput {
  linkId?: unknown;
  productId?: unknown;
}

export type CreateOrderResult =
  | { ok: true; orderId: string; amount: number; currency: string; keyId: string }
  | { ok: false; status: number; error: string };

export type CompletePaymentResult =
  | { ok: true; session: DownloadSession; replay: boolean; amountRupees: number }
  | { ok: false; status: number; error: string };

class OrderAlreadyUsedError extends Error {}

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Resolves the purchase exactly as the pay page identifies it: payment link id, else product id. */
async function resolvePurchase(input: { linkId?: unknown; productId?: unknown }) {
  const requestedProduct = str(input.productId);
  const linkId = str(input.linkId);
  const linkKey = linkId || requestedProduct || "briefvault";
  await ensureSeeded();
  const link = await getLinkById(linkKey);
  if (!link) return null;
  const productId = linkId ? link.productId : requestedProduct || "briefvault";
  return { link, linkKey, productId };
}

/**
 * Creates a Razorpay order for a purchase. The amount is always the server-side price (payment link
 * price with pricing overrides); nothing amount-related is read from the client.
 */
export async function createPaymentOrder(
  input: CreateOrderInput,
  createOrder: CreateOrder = createRazorpayOrder,
): Promise<CreateOrderResult> {
  const creds = getRazorpayCredentials();
  if (!creds) return { ok: false, status: 503, error: "Payments are not configured" };
  const purchase = await resolvePurchase(input);
  if (!purchase) return { ok: false, status: 404, error: "Payment link not found" };
  const { link, productId } = purchase;
  const amountPaise = Math.round(link.amount * 100);
  if (!Number.isSafeInteger(amountPaise) || amountPaise < 100) {
    return { ok: false, status: 400, error: "This product is not available for online payment." };
  }
  const order = await createOrder({
    amountPaise,
    receipt: `rcpt_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`,
    notes: { link_id: link.id.slice(0, 100), product_id: productId.slice(0, 100) },
  });
  await prisma.paymentOrder.create({
    data: {
      razorpayOrderId: order.id,
      linkId: link.id.slice(0, 100),
      productId: productId.slice(0, 100),
      amountPaise,
      currency: "INR",
      status: "created",
    },
  });
  return { ok: true, orderId: order.id, amount: amountPaise, currency: "INR", keyId: creds.keyId };
}

/**
 * Verifies the Razorpay payment against a server-created order, then marks the order paid and
 * creates the download session, the payment record and the link counter increment in one
 * transaction. Idempotent per Razorpay payment id: a replay returns the existing session (only for
 * the same customer email) and increments nothing.
 */
export async function completePayment(
  input: CompletePaymentInput,
  fetchPayment?: FetchPayment,
): Promise<CompletePaymentResult> {
  const paymentId = input.paymentId;
  if (!isValidPaymentId(paymentId)) {
    return { ok: false, status: 400, error: "A valid Razorpay payment reference is required." };
  }
  const orderId = str(input.orderId);
  const signature = str(input.signature);
  if (!orderId || !signature) {
    return { ok: false, status: 400, error: "Razorpay order id and payment signature are required." };
  }
  const creds = getRazorpayCredentials();
  if (!creds) return { ok: false, status: 503, error: "Payment verification is not configured" };
  // The signature is checked before anything else (including replays), so an unsigned or forged
  // request never reaches the database.
  if (!isValidOrderId(orderId) || !verifyCheckoutSignature(orderId, paymentId, signature, creds.keySecret)) {
    return { ok: false, status: 400, error: "Payment signature verification failed" };
  }
  const email = input.customerEmail.trim();

  // Replay: a verified payment already has a record.
  const existing = await prisma.payment.findUnique({ where: { razorpayPaymentId: paymentId } });
  if (existing) return replay(existing, input);

  const purchase = await resolvePurchase(input);
  if (!purchase) return { ok: false, status: 404, error: "Payment link not found" };
  const { link, linkKey, productId } = purchase;

  const order = await prisma.paymentOrder.findUnique({ where: { razorpayOrderId: orderId } });
  if (!order) return { ok: false, status: 400, error: "Unknown payment order." };
  if (order.status !== "created") {
    return { ok: false, status: 409, error: "This payment order has already been used." };
  }
  if (order.linkId !== link.id || order.productId !== productId) {
    return { ok: false, status: 400, error: "This payment order does not match the product being purchased." };
  }

  const verified = await verifyPayment(
    { paymentId, orderId, signature, expectedAmountPaise: order.amountPaise },
    fetchPayment,
  );
  if (!verified.ok) return verified;

  const paidRupees = order.amountPaise / 100;
  const productName = str(input.productName) || link.productName || productId;
  const sessionParams = {
    productId,
    productName,
    customerName: input.customerName.trim(),
    customerEmail: email,
    customerPhone: input.customerPhone.trim(),
    customerAddress: input.customerAddress.trim(),
    paymentId,
    amount: paidRupees,
  };

  const pkg = await ensurePackageFor(sessionParams);
  const sessionToken = crypto.randomBytes(16).toString("hex");

  try {
    const session = await prisma.$transaction(async (tx) => {
      // Conditional update: of two concurrent completes for one order, only one can win.
      const claimed = await tx.paymentOrder.updateMany({
        where: { razorpayOrderId: orderId, status: "created" },
        data: { status: "paid", paidAt: new Date(), razorpayPaymentId: paymentId },
      });
      if (claimed.count !== 1) throw new OrderAlreadyUsedError();
      await tx.payment.create({
        data: {
          razorpayPaymentId: paymentId,
          orderId: orderId.slice(0, 100),
          productId: productId.slice(0, 100),
          linkId: link.id.slice(0, 100),
          amount: paidRupees,
          currency: "INR",
          status: verified.payment.status.slice(0, 20),
          sessionToken,
          source: "api",
        },
      });
      const created = await createSessionRow(
        {
          sessionToken,
          packageToken: pkg.token,
          productId: productId.slice(0, 100),
          productName: (pkg.productName || productName).slice(0, 150),
          version: pkg.version || "v1.0.0",
          customerName: sessionParams.customerName.slice(0, 150),
          customerEmail: email.slice(0, 254),
          customerPhone: sessionParams.customerPhone.slice(0, 30),
          customerAddress: sessionParams.customerAddress,
          paymentId: paymentId.slice(0, 100),
          amount: paidRupees,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
        tx,
      );
      await incrementPaidCount(linkKey, tx);
      return created;
    }, TX_OPTIONS);
    return { ok: true, session, replay: false, amountRupees: paidRupees };
  } catch (e) {
    if (e instanceof OrderAlreadyUsedError) {
      return { ok: false, status: 409, error: "This payment order has already been used." };
    }
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      const again = await prisma.payment.findUnique({ where: { razorpayPaymentId: paymentId } });
      if (again) return replay(again, input);
    }
    throw e;
  }
}

async function replay(
  payment: { razorpayPaymentId: string; sessionToken: string | null; amount: number; productId: string | null },
  input: CompletePaymentInput,
): Promise<CompletePaymentResult> {
  const email = input.customerEmail.trim().toLowerCase();
  let session = payment.sessionToken ? await getSession(payment.sessionToken) : null;
  if (session && session.customerEmail.trim().toLowerCase() !== email) {
    return { ok: false, status: 409, error: "This payment has already been used." };
  }
  if (!session) {
    // Session was removed (e.g. its package was deleted): issue a fresh one for the same payment.
    session = await createDownloadSession({
      productId: payment.productId || str(input.productId) || "briefvault",
      productName: str(input.productName) || payment.productId || "SaaS Product",
      customerName: input.customerName.trim(),
      customerEmail: input.customerEmail.trim(),
      customerPhone: input.customerPhone.trim(),
      customerAddress: input.customerAddress.trim(),
      paymentId: payment.razorpayPaymentId,
      amount: payment.amount,
    });
    await prisma.payment.updateMany({
      where: { razorpayPaymentId: payment.razorpayPaymentId, sessionToken: payment.sessionToken },
      data: { sessionToken: session.sessionToken },
    });
  }
  return { ok: true, session, replay: true, amountRupees: payment.amount };
}
