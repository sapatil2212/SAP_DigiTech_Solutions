import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "../../database/prisma";
import type { DownloadSession } from "../../storageManager";
import { createDownloadSession, ensurePackageFor } from "../downloads/downloads.service";
import { createSessionRow, getSession, TX_OPTIONS } from "../downloads/sessions.repository";
import { ensureSeeded, getLinkById, incrementPaidCount } from "./paymentLinks.repository";
import { isValidPaymentId, verifyPayment, type FetchPayment } from "./razorpay.service";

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

export type CompletePaymentResult =
  | { ok: true; session: DownloadSession; replay: boolean; amountRupees: number }
  | { ok: false; status: number; error: string };

const str = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/**
 * Verifies the Razorpay payment, then creates the download session, the payment record and the
 * link counter increment in one transaction. Idempotent per Razorpay payment id: a replay returns
 * the existing session (only for the same customer email) and increments nothing.
 */
export async function completePayment(
  input: CompletePaymentInput,
  fetchPayment?: FetchPayment,
): Promise<CompletePaymentResult> {
  const paymentId = input.paymentId;
  if (!isValidPaymentId(paymentId)) {
    return { ok: false, status: 400, error: "A valid Razorpay payment reference is required." };
  }
  const email = input.customerEmail.trim();

  // Replay: a verified payment already has a record.
  const existing = await prisma.payment.findUnique({ where: { razorpayPaymentId: paymentId } });
  if (existing) return replay(existing, input);

  const requestedProduct = str(input.productId);
  const linkId = str(input.linkId);
  const linkKey = linkId || requestedProduct || "briefvault";
  await ensureSeeded();
  const link = await getLinkById(linkKey);
  if (!link) return { ok: false, status: 404, error: "Payment link not found" };
  const expectedAmountPaise = Math.round(link.amount * 100);

  const verified = await verifyPayment(
    {
      paymentId,
      orderId: str(input.orderId),
      signature: str(input.signature),
      expectedAmountPaise,
      linkId,
    },
    fetchPayment,
  );
  if (!verified.ok) return verified;

  const productId = linkId ? link.productId : requestedProduct || "briefvault";
  const productName = str(input.productName) || link.productName || productId;
  const sessionParams = {
    productId,
    productName,
    customerName: input.customerName.trim(),
    customerEmail: email,
    customerPhone: input.customerPhone.trim(),
    customerAddress: input.customerAddress.trim(),
    paymentId,
    amount: link.amount,
  };

  const pkg = await ensurePackageFor(sessionParams);
  const sessionToken = crypto.randomBytes(16).toString("hex");
  try {
    const session = await prisma.$transaction(async (tx) => {
      await tx.payment.create({
        data: {
          razorpayPaymentId: paymentId,
          orderId: str(input.orderId)?.slice(0, 100),
          productId: productId.slice(0, 100),
          linkId: linkId?.slice(0, 100),
          amount: link.amount,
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
          amount: link.amount,
          expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        },
        tx,
      );
      await incrementPaidCount(linkKey, tx);
      return created;
    }, TX_OPTIONS);
    return { ok: true, session, replay: false, amountRupees: link.amount };
  } catch (e) {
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
