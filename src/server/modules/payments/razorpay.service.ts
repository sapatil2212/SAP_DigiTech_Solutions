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

/**
 * Razorpay REST base URL. Always https://api.razorpay.com/v1 unless RAZORPAY_API_BASE points at a
 * loopback http(s) URL (used only by the local test harness to mock Razorpay).
 */
export function razorpayApiBase(): string {
  const override = getEnvVar("RAZORPAY_API_BASE");
  if (override) {
    try {
      const u = new URL(override);
      if ((u.hostname === "127.0.0.1" || u.hostname === "localhost") && (u.protocol === "http:" || u.protocol === "https:")) {
        return override.replace(/\/+$/, "");
      }
    } catch {
      /* fall through to the real API */
    }
  }
  return "https://api.razorpay.com/v1";
}

/** Fetches the payment from the Razorpay API (Basic auth). Null when Razorpay answers 4xx. */
export const fetchPaymentFromRazorpay: FetchPayment = async (paymentId) => {
  const creds = getRazorpayCredentials();
  if (!creds) throw new Error("Razorpay credentials not configured");
  const res = await fetch(`${razorpayApiBase()}/payments/${encodeURIComponent(paymentId)}`, {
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

/** A Razorpay order as returned by the Orders API (subset). */
export interface RazorpayOrder {
  id: string;
  amount: number; // paise
  currency: string;
}

export type CreateOrder = (input: {
  amountPaise: number;
  receipt: string;
  notes: Record<string, string>;
}) => Promise<RazorpayOrder>;

const ORDER_ID_RE = /^order_[A-Za-z0-9]{6,40}$/;
export function isValidOrderId(id: unknown): id is string {
  return typeof id === "string" && ORDER_ID_RE.test(id);
}

/** Creates an order through the Razorpay Orders API (Basic auth). Never logs the response. */
export const createRazorpayOrder: CreateOrder = async ({ amountPaise, receipt, notes }) => {
  const creds = getRazorpayCredentials();
  if (!creds) throw new Error("Razorpay credentials not configured");
  const res = await fetch(`${razorpayApiBase()}/orders`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64")}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt, notes }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Razorpay Orders API returned ${res.status}`);
  const body = (await res.json()) as Partial<RazorpayOrder>;
  if (!isValidOrderId(body.id) || body.amount !== amountPaise || body.currency !== "INR") {
    throw new Error("Razorpay Orders API returned an unexpected order");
  }
  return { id: body.id, amount: body.amount, currency: body.currency };
};

/**
 * Proves a payment is real, paid and belongs to the server-created order before anything is fulfilled.
 *  1. HMAC_SHA256(order_id|payment_id, key secret) must match the client signature (constant time).
 *  2. The payment is fetched from the Razorpay API; its id must match, it must belong to the order,
 *     and its status must be `captured` (or `authorized` only when RAZORPAY_ACCEPT_AUTHORIZED=true).
 *  3. Currency must be INR and the amount must equal the stored order amount in paise.
 * Never logs or returns Razorpay response bodies.
 */
export async function verifyPayment(
  input: { paymentId: string; orderId: string; signature: string; expectedAmountPaise: number },
  fetchPayment: FetchPayment = fetchPaymentFromRazorpay,
): Promise<VerifyResult> {
  const creds = getRazorpayCredentials();
  if (!creds) return { ok: false, status: 503, error: "Payment verification is not configured" };
  if (!isValidPaymentId(input.paymentId)) return { ok: false, status: 400, error: "Invalid payment reference" };
  if (!isValidOrderId(input.orderId) || typeof input.signature !== "string" || !input.signature) {
    return { ok: false, status: 400, error: "Payment signature verification failed" };
  }
  if (!verifyCheckoutSignature(input.orderId, input.paymentId, input.signature, creds.keySecret)) {
    return { ok: false, status: 400, error: "Payment signature verification failed" };
  }
  let payment: RazorpayPayment | null;
  try {
    payment = await fetchPayment(input.paymentId);
  } catch (err) {
    console.error("Razorpay payment lookup failed:", err instanceof Error ? err.name : "error");
    return { ok: false, status: 502, error: "Could not verify payment with the payment provider" };
  }
  if (!payment || payment.id !== input.paymentId) return { ok: false, status: 402, error: "Payment not found" };
  if (payment.order_id !== input.orderId) {
    return { ok: false, status: 400, error: "Payment signature verification failed" };
  }
  const acceptAuthorized = getEnvVar("RAZORPAY_ACCEPT_AUTHORIZED").toLowerCase() === "true";
  const paid = payment.status === "captured" || (acceptAuthorized && payment.status === "authorized");
  if (!paid) return { ok: false, status: 402, error: "Payment has not been completed" };
  if (payment.currency !== "INR" || payment.amount !== input.expectedAmountPaise) {
    return { ok: false, status: 402, error: "Payment amount does not match the product price" };
  }
  return { ok: true, payment };
}