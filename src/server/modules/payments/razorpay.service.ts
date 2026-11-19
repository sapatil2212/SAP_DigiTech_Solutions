import crypto from "crypto";
import { getEnvVar } from "../../config/env";

/** Subset of the Razorpay payment entity that we check. */
export interface RazorpayPayment {
  id: string;
  status: string;
  amount: number; // paise
  currency: string;
  order_id?: string | null;
  notes?: Record<string, unknown> | unknown[] | null;
}

export type FetchPayment = (paymentId: string) => Promise<RazorpayPayment | null>;

export type VerifyResult =
  | { ok: true; payment: RazorpayPayment }
  | { ok: false; status: number; error: string };

const PAYMENT_ID_RE = /^pay_[A-Za-z0-9]{6,40}$/;

export function isValidPaymentId(id: unknown): id is string {
  return typeof id === "string" && PAYMENT_ID_RE.test(id);
}

export function getRazorpayCredentials(): { keyId: string; keySecret: string } | null {
  const keyId = getEnvVar("RAZORPAY_KEY_ID");
  const keySecret = getEnvVar("RAZORPAY_KEY_SECRET");
  return keyId && keySecret ? { keyId, keySecret } : null;
}

/** Constant-time comparison of two strings (length is compared first, as timingSafeEqual requires). */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, "utf-8");
  const bb = Buffer.from(b, "utf-8");
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

/** HMAC SHA256 of `order_id|payment_id` with the key secret, as documented for Standard Checkout. */
export function verifyCheckoutSignature(orderId: string, paymentId: string, signature: string, secret: string): boolean {
  const expected = crypto.createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  return safeEqual(expected, signature);
}

/** Fetches the payment from the Razorpay API (Basic auth). Null when Razorpay answers 4xx. */
export const fetchPaymentFromRazorpay: FetchPayment = async (paymentId) => {
  const creds = getRazorpayCredentials();
  if (!creds) throw new Error("Razorpay credentials not configured");
  const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, {
    headers: {
      Authorization: `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64")}`,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status >= 400 && res.status < 500) return null;
  if (!res.ok) throw new Error(`Razorpay API returned ${res.status}`);
  return (await res.json()) as RazorpayPayment;
};

/**
 * Proves a payment is real and paid before anything is fulfilled.
 *  1. If the client sent `orderId` + `signature`, the HMAC must match (constant time).
 *  2. The payment is fetched from the Razorpay API; its id must match and its status must be
 *     `captured` (or `authorized` only when RAZORPAY_ACCEPT_AUTHORIZED=true).
 *  3. Currency must be INR and the amount must equal the server-side price in paise.
 * Never logs or returns Razorpay response bodies.
 */
export async function verifyPayment(
  input: { paymentId: string; orderId?: string; signature?: string; expectedAmountPaise: number; linkId?: string },
  fetchPayment: FetchPayment = fetchPaymentFromRazorpay,
): Promise<VerifyResult> {
  const creds = getRazorpayCredentials();
  if (!creds) return { ok: false, status: 503, error: "Payment verification is not configured" };
  if (!isValidPaymentId(input.paymentId)) return { ok: false, status: 400, error: "Invalid payment reference" };

  if (input.orderId || input.signature) {
    const ok =
      typeof input.orderId === "string" &&
      typeof input.signature === "string" &&
      verifyCheckoutSignature(input.orderId, input.paymentId, input.signature, creds.keySecret);
    if (!ok) return { ok: false, status: 400, error: "Payment signature verification failed" };
  }

  let payment: RazorpayPayment | null;
  try {
    payment = await fetchPayment(input.paymentId);
  } catch (err) {
    console.error("Razorpay payment lookup failed:", err instanceof Error ? err.name : "error");
    return { ok: false, status: 502, error: "Could not verify payment with the payment provider" };
  }
  if (!payment || payment.id !== input.paymentId) return { ok: false, status: 402, error: "Payment not found" };

  const acceptAuthorized = getEnvVar("RAZORPAY_ACCEPT_AUTHORIZED").toLowerCase() === "true";
  const paid = payment.status === "captured" || (acceptAuthorized && payment.status === "authorized");
  if (!paid) return { ok: false, status: 402, error: "Payment has not been completed" };
  if (payment.currency !== "INR" || payment.amount !== input.expectedAmountPaise) {
    return { ok: false, status: 402, error: "Payment amount does not match the product price" };
  }
  if (input.orderId && payment.order_id && payment.order_id !== input.orderId) {
    return { ok: false, status: 400, error: "Payment signature verification failed" };
  }
  const notes = payment.notes && !Array.isArray(payment.notes) ? payment.notes : undefined;
  const noteLink = notes?.link_id;
  if (input.linkId && typeof noteLink === "string" && noteLink && noteLink !== input.linkId) {
    return { ok: false, status: 402, error: "Payment does not belong to this product" };
  }
  return { ok: true, payment };
}
