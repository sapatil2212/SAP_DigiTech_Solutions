import { createReadStream } from "fs";
import { stat } from "fs/promises";
import { Readable } from "stream";
import { DEFAULT_PRODUCT_PAYMENT_CONFIGS, type CustomProductDetail } from "./storageManager";
import { listPackages } from "./modules/packages/packages.repository";
import { resolveStoragePath } from "./modules/packages/storageFiles";
import { listSessions, recordDownload } from "./modules/downloads/sessions.repository";
import {
  createDownloadSession,
  deletePackage,
  inspectToken,
  savePackage,
} from "./modules/downloads/downloads.service";
import { z } from "zod";
import { completePayment, createPaymentOrder } from "./modules/payments/payments.service";
import {
  listCustomProducts,
  saveCustomProduct,
  deleteCustomProduct,
  listOverrides,
  saveOverride,
  deleteOverride,
} from "./modules/products/products.repository";
import {
  listAllLinks,
  createLink,
  getLinkById,
  deleteLink,
  ensureSeeded,
} from "./modules/payments/paymentLinks.repository";
import { sendCustomerDownloadEmail, sendAdminPurchaseNotificationEmail } from "./emailService";
import { handleCareersApi } from "./careersApi";
import { handleAuthApi, requireAdmin } from "./adminAuth";
import { handleEmployeeApi } from "./employeeApi";
import { handleSalesApi } from "./salesApi";
import { handleAdminSalesApi } from "./adminSalesApi";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
  "Pragma": "no-cache",
  "Expires": "0",
};

// ───────────── payment order throttle (per IP, in memory) ─────────────
const ORDER_WINDOW_MS = 10 * 60 * 1000;
const ORDER_MAX_PER_WINDOW = 20;
const ORDER_MAP_CAP = 10_000;
const orderHits = new Map<string, number[]>();

function orderRetryAfter(request: Request): number {
  if (orderHits.size > ORDER_MAP_CAP) orderHits.clear();
  const ip = (request.headers.get("x-forwarded-for")?.split(",")[0] || "").trim().slice(0, 64) || "unknown";
  const now = Date.now();
  const arr = (orderHits.get(ip) || []).filter((t) => now - t < ORDER_WINDOW_MS);
  if (arr.length >= ORDER_MAX_PER_WINDOW) {
    orderHits.set(ip, arr);
    return Math.ceil((arr[0] + ORDER_WINDOW_MS - now) / 1000);
  }
  arr.push(now);
  orderHits.set(ip, arr);
  return 0;
}

// Amounts are never accepted from the client: only the purchase identifier is read.
const createOrderSchema = z.object({
  linkId: z.string().trim().min(1).max(100).optional(),
  productId: z.string().trim().min(1).max(100).optional(),
});

/**
 * Handle incoming storage, payment fulfillment, and expiring download API requests
 */
export async function handleStorageApi(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const pathname = url.pathname;

  // Super admin auth API (/api/auth/*)
  const authResponse = await handleAuthApi(request);
  if (authResponse) return authResponse;

  // Employee portal API (/api/employee/*, same-origin only)
  const employeeResponse = await handleEmployeeApi(request);
  if (employeeResponse) return employeeResponse;

  // Sales portal API (/api/sales/*, employee session)
  const salesResponse = await handleSalesApi(request);
  if (salesResponse) return salesResponse;

  // Careers API (same-origin only, handled before the generic wildcard CORS preflight)
  const careersResponse = await handleCareersApi(request);
  if (careersResponse) return careersResponse;

  // Handle CORS preflight
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  // Every /api/admin/* endpoint requires a valid super admin session (401 otherwise).
  // Public equivalents live under /api/products, /api/pricing, /api/payment*, /api/package-info, /api/download.
  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
    const denied = requireAdmin(request);
    if (denied) return denied;
  }

  // 1f. Products List: GET /api/admin/products or GET /api/products
  if ((pathname === "/api/admin/products" || pathname === "/api/products") && request.method === "GET") {
    try {
      const customProducts = await listCustomProducts();
      const pricingOverrides = await listOverrides();
      return new Response(JSON.stringify({ success: true, customProducts, pricingOverrides }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("Failed to list custom products:", err);
      return new Response(JSON.stringify({ error: "Failed to list products" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // 1g. Admin Create Product: POST /api/admin/products
  if (pathname === "/api/admin/products" && request.method === "POST") {
    try {
      const body = await request.json();
      const {
        id,
        name,
        tagline,
        url: productUrl,
        badge,
        categoryName,
        categoryGroup,
        heroDesc,
        detailedDesc,
        techStack,
        features,
        whiteLabel,
        sourceCodeOffer,
        interactiveCapabilities,
        faqs,
        stats,
        localImg,
      } = body;

      if (!id || !name || !heroDesc) {
        return new Response(
          JSON.stringify({ error: "Product ID, Name, and Hero Description are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const product: CustomProductDetail = {
        id: id.toLowerCase().trim().replace(/[^a-z0-9_-]/g, ""),
        name: name.trim(),
        tagline: tagline?.trim() || `${name} — Production SaaS Platform`,
        url: productUrl?.trim() || `https://${id.toLowerCase().trim()}.com/`,
        localImg: localImg?.trim() || "/assets/work/website-preview/briefvault.png",
        badge: badge?.trim() || "NEW SAAS",
        categoryName: categoryName?.trim() || "AI & Automation",
        categoryGroup: categoryGroup === "Operations & Growth" ? "Operations & Growth" : "AI & Automation",
        heroDesc: heroDesc.trim(),
        detailedDesc: detailedDesc?.trim() || heroDesc.trim(),
        techStack: Array.isArray(techStack) && techStack.length > 0 ? techStack : ["React 19", "TypeScript", "Node.js", "TailwindCSS"],
        features: Array.isArray(features) ? features : [],
        whiteLabel: Array.isArray(whiteLabel) ? whiteLabel : [],
        sourceCodeOffer: sourceCodeOffer || {
          fixedPrice: 1999,
          originalPrice: 49999,
          discountPercentage: 96,
          licenseName: "Full Commercial Source Code License",
          deliveryMethod: "Instant Encrypted Download (5-Min Expiring Session)",
          deliverables: [
            "Complete Frontend & Backend Source Code",
            "Docker Deployment & Environment Configs",
            "Full Commercial Rights with Zero Royalties",
          ],
          featuresIncluded: [
            "Lifetime Commercial License",
            "1 Year of Updates & Support",
          ],
          techStackDetailed: [
            { category: "Frontend", techs: ["React 19", "TypeScript", "TailwindCSS"] },
            { category: "Backend", techs: ["Node.js", "RESTful API"] },
          ],
        },
        interactiveCapabilities: Array.isArray(interactiveCapabilities) ? interactiveCapabilities : [],
        faqs: Array.isArray(faqs) ? faqs : [],
        stats: Array.isArray(stats) ? stats : [],
      };

      const saved = await saveCustomProduct(product);
      return new Response(JSON.stringify({ success: true, product: saved }), {
        status: 201,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err: any) {
      console.error("Failed to create custom product:", err);
      return new Response(JSON.stringify({ error: err?.message || "Failed to create product" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // 1h. Admin Delete Product: DELETE /api/admin/products/:id
  if (pathname.startsWith("/api/admin/products/") && request.method === "DELETE") {
    const prodId = pathname.replace("/api/admin/products/", "").trim();
    const success = await deleteCustomProduct(prodId);
    return new Response(JSON.stringify({ success }), {
      status: success ? 200 : 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 1i. Product Pricing Overrides List: GET /api/admin/pricing or GET /api/pricing
  if ((pathname === "/api/admin/pricing" || pathname === "/api/pricing") && request.method === "GET") {
    try {
      const pricingOverrides = await listOverrides();
      return new Response(JSON.stringify({ success: true, pricingOverrides }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("Failed to list pricing overrides:", err);
      return new Response(JSON.stringify({ error: "Failed to list pricing overrides" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // 1j. Product Pricing Update: POST /api/admin/pricing
  if (pathname === "/api/admin/pricing" && request.method === "POST") {
    try {
      const body = await request.json();
      const { productId, fixedPrice, originalPrice, discountPercentage } = body;

      if (!productId || fixedPrice === undefined || fixedPrice === null) {
        return new Response(
          JSON.stringify({ error: "Product ID and Fixed Price are required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await ensureSeeded();
      const override = await saveOverride({
        productId,
        fixedPrice: Number(fixedPrice),
        originalPrice: originalPrice !== undefined ? Number(originalPrice) : undefined,
        discountPercentage: discountPercentage !== undefined ? Number(discountPercentage) : undefined,
      });

      return new Response(
        JSON.stringify({
          success: true,
          override,
          pricingOverrides: await listOverrides(),
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (err: any) {
      console.error("Failed to save price override:", err);
      return new Response(
        JSON.stringify({ error: err?.message || "Failed to update product pricing." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // 1k. Product Pricing Reset: DELETE /api/admin/pricing/:productId
  if (pathname.startsWith("/api/admin/pricing/") && request.method === "DELETE") {
    const prodId = pathname.replace("/api/admin/pricing/", "").trim();
    const success = await deleteOverride(prodId);
    return new Response(
      JSON.stringify({
        success,
        pricingOverrides: await listOverrides(),
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 0. Create a server-side Razorpay order: POST /api/payment/order
  if (pathname === "/api/payment/order" && request.method === "POST") {
    const jsonHeaders = { ...corsHeaders, "Content-Type": "application/json" };
    const retry = orderRetryAfter(request);
    if (retry > 0) {
      return new Response(JSON.stringify({ error: "Too many payment attempts. Please try again shortly." }), {
        status: 429,
        headers: { ...jsonHeaders, "Retry-After": String(retry) },
      });
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400, headers: jsonHeaders });
    }
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      return new Response(JSON.stringify({ error: "A valid payment link or product id is required." }), {
        status: 400,
        headers: jsonHeaders,
      });
    }
    try {
      const result = await createPaymentOrder(parsed.data);
      if (!result.ok) {
        return new Response(JSON.stringify({ error: result.error }), { status: result.status, headers: jsonHeaders });
      }
      return new Response(
        JSON.stringify({ orderId: result.orderId, amount: result.amount, currency: result.currency, keyId: result.keyId }),
        { status: 200, headers: jsonHeaders },
      );
    } catch (err) {
      console.error("Payment order creation failed:", err instanceof Error ? err.name : "error");
      return new Response(JSON.stringify({ error: "Could not start the payment. Please try again." }), {
        status: 502,
        headers: jsonHeaders,
      });
    }
  }

  // 1. Payment Completion & 5-Minute Link Generation: POST /api/payment/complete
  if (pathname === "/api/payment/complete" && request.method === "POST") {
    try {
      const body = await request.json();
      const {
        paymentId,
        orderId,
        signature,
        productId,
        productName,
        customerName,
        customerEmail,
        customerPhone,
        customerAddress,
        linkId,
      } = body;

      if (
        ![customerName, customerEmail, customerPhone, customerAddress].every(
          (v) => typeof v === "string" && v.trim(),
        )
      ) {
        return new Response(
          JSON.stringify({
            error: "All customer billing fields (name, email, phone, address) are strictly mandatory.",
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Verify the Razorpay payment BEFORE any session exists; idempotent per payment id.
      const result = await completePayment({
        paymentId,
        orderId,
        signature,
        productId,
        productName,
        customerName,
        customerEmail,
        customerPhone,
        customerAddress,
        linkId,
      });
      if (!result.ok) {
        return new Response(JSON.stringify({ error: result.error }), {
          status: result.status,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const session = result.session;
      const amount = result.amountRupees;

      const origin = url.origin || "https://sapdigitechsolutions.in";
      const downloadPortalUrl = `${origin}/download/${session.sessionToken}`;
      const directDownloadUrl = `${origin}/api/download/${session.sessionToken}`;

      // Emails go out once per payment; a replayed request only returns the existing session.
      if (!result.replay) {
      // Asynchronously trigger customer email with 5-minute link
      sendCustomerDownloadEmail({
        customerEmail: session.customerEmail,
        customerName: session.customerName,
        productName: session.productName,
        paymentId: session.paymentId || "N/A",
        downloadPortalUrl,
        directDownloadUrl,
        expiresInMinutes: 5,
      }).catch((emailErr) => {
        console.error("Async customer email error:", emailErr);
      });

      // Asynchronously trigger comprehensive admin purchase alert with full lead dossier
      sendAdminPurchaseNotificationEmail({
        customerName: session.customerName,
        customerEmail: session.customerEmail,
        customerPhone: session.customerPhone,
        customerAddress: session.customerAddress,
        productName: session.productName,
        productId: session.productId,
        paymentId: session.paymentId || "N/A",
        amount: amount ? Number(amount) : undefined,
        downloadPortalUrl,
        directDownloadUrl,
        createdAt: new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" }),
      }).catch((adminEmailErr) => {
        console.error("Async admin purchase email alert error:", adminEmailErr);
      });

      }

      return new Response(
        JSON.stringify({
          success: true,
          token: session.sessionToken,
          portalUrl: downloadPortalUrl,
          downloadUrl: directDownloadUrl,
          expiresAt: session.expiresAt,
          remainingSeconds: result.replay
            ? Math.max(0, Math.floor((session.expiresAt - Date.now()) / 1000))
            : 300,
          customerEmail: session.customerEmail,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (err) {
      console.error("❌ Failed to process payment completion:", err);
      return new Response(
        JSON.stringify({ error: "Failed to complete payment fulfillment" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // 1a. Admin Customer Purchases / Sessions List: GET /api/admin/sessions or GET /api/admin/orders
  if ((pathname === "/api/admin/sessions" || pathname === "/api/admin/orders") && request.method === "GET") {
    try {
      const sessions = await listSessions();
      return new Response(JSON.stringify({ success: true, sessions }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("Failed to list purchase sessions:", err);
      return new Response(JSON.stringify({ error: "Failed to list customer orders" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // 1b. Admin Payment Links List: GET /api/admin/payment-links
  if (pathname === "/api/admin/payment-links" && request.method === "GET") {
    try {
      await ensureSeeded();
      const links = await listAllLinks();
      return new Response(JSON.stringify({ success: true, links }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("Failed to list payment links:", err);
      return new Response(JSON.stringify({ error: "Failed to list payment links" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // 1c. Admin Create Unique Payment Link: POST /api/admin/payment-links
  if (pathname === "/api/admin/payment-links" && request.method === "POST") {
    try {
      const body = await request.json();
      const {
        productId,
        productName,
        amount,
        originalPrice,
        clientName,
        clientEmail,
        clientPhone,
        notes,
        validityDays,
      } = body;

      if (!productId || amount === undefined || amount === null) {
        return new Response(
          JSON.stringify({ error: "Product ID and Amount are required" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const resolvedName = productName || (DEFAULT_PRODUCT_PAYMENT_CONFIGS.find(c => c.id === productId)?.name) || productId;

      const link = await createLink({
        productId,
        productName: resolvedName,
        amount: Number(amount),
        originalPrice: originalPrice ? Number(originalPrice) : undefined,
        clientName,
        clientEmail,
        clientPhone,
        notes,
        validityDays: validityDays ? Number(validityDays) : null,
      });

      return new Response(JSON.stringify({ success: true, link }), {
        status: 201,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    } catch (err: any) {
      console.error("Failed to create payment link:", err);
      return new Response(JSON.stringify({ error: err?.message || String(err) }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
  }

  // 1d. Admin Delete Payment Link: DELETE /api/admin/payment-links/:id
  if (pathname.startsWith("/api/admin/payment-links/") && request.method === "DELETE") {
    const linkId = pathname.replace("/api/admin/payment-links/", "").trim();
    const success = await deleteLink(linkId);
    return new Response(JSON.stringify({ success }), {
      status: success ? 200 : 404,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 1e. Public Payment Link Info: GET /api/payment-link/:id
  if (pathname.startsWith("/api/payment-link/") && request.method === "GET") {
    const linkId = pathname.replace("/api/payment-link/", "").trim();
    await ensureSeeded();
    const link = await getLinkById(linkId);
    if (!link) {
      return new Response(JSON.stringify({ error: "Payment link not found or expired" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ success: true, link }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // 2. Link Refresh Disabled for Security: POST /api/download-link/refresh
  if (pathname === "/api/download-link/refresh") {
    return new Response(
      JSON.stringify({
        error: "Link regeneration is disabled for security and license protection. Please contact official support.",
      }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 3. Upload API: POST /api/admin/upload
  if (pathname === "/api/admin/upload" && request.method === "POST") {
    try {
      const formData = await request.formData();
      const file = formData.get("file") as File | null;
      const productId = ((formData.get("productId") as string) || "product").slice(0, 100);
      const productName = ((formData.get("productName") as string) || productId).slice(0, 150);
      const version = ((formData.get("version") as string) || "v1.0.0").slice(0, 30);

      if (!file || !(file instanceof File) || file.size === 0) {
        return new Response(
          JSON.stringify({ error: "Missing or invalid file" }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const originalFileName = (file.name || `${productId}.bin`).slice(0, 255);

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      const pkg = await savePackage({
        buffer,
        originalFileName,
        productId,
        productName,
        version,
      });

      // Also create a default 5-minute session for instant testing
      const session = await createDownloadSession({
        productId,
        productName,
        customerName: "Admin User",
        customerEmail: "admin@sapdigitechsolutions.in",
        validityMinutes: 5,
      });

      return new Response(
        JSON.stringify({ success: true, package: pkg, initialSessionToken: session.sessionToken }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (err) {
      console.error("❌ Failed to process code upload:", err);
      return new Response(
        JSON.stringify({
          error: "Upload failed",
          message: err instanceof Error ? err.message : "Unknown error",
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // 4. List all packages: GET /api/admin/files
  if (pathname === "/api/admin/files" && request.method === "GET") {
    try {
      const files = await listPackages();
      return new Response(
        JSON.stringify({ success: true, files }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({ error: "Failed to list files" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  }

  // 5. Delete package: DELETE /api/admin/files/:token
  if (pathname.startsWith("/api/admin/files/") && request.method === "DELETE") {
    const token = pathname.replace("/api/admin/files/", "").trim();
    if (!token) {
      return new Response(
        JSON.stringify({ error: "Missing token" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const success = await deletePackage(token);
    return new Response(
      JSON.stringify({ success }),
      { status: success ? 200 : 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 6. Public Package & Expiration Metadata: GET /api/package-info/:token
  if (pathname.startsWith("/api/package-info/") && request.method === "GET") {
    const token = pathname.replace("/api/package-info/", "").trim();
    const inspection = await inspectToken(token);

    if (!inspection) {
      return new Response(
        JSON.stringify({ error: "Package or download session not found" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { session, pkg, isExpired, remainingSeconds, remainingFormatted } = inspection;

    return new Response(
      JSON.stringify({
        success: true,
        isExpired,
        remainingSeconds,
        remainingFormatted,
        expiresAt: session.expiresAt,
        package: {
          token,
          sessionToken: session.sessionToken,
          productId: pkg.productId,
          productName: pkg.productName,
          version: pkg.version,
          fileName: pkg.fileName,
          fileSizeFormatted: pkg.fileSizeFormatted,
          uploadedAt: pkg.uploadedAt,
          downloadCount: session.downloadCount,
          downloadUrl: `/api/download/${token}`,
          customerName: session.customerName,
          customerEmail: session.customerEmail,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  // 7. Secure 5-Minute Enforced Streaming Download: GET|HEAD /api/download/:token
  if (pathname.startsWith("/api/download/") && (request.method === "GET" || request.method === "HEAD")) {
    const token = pathname.replace("/api/download/", "").trim();
    const inspection = await inspectToken(token);
    const filePath = inspection ? resolveStoragePath(inspection.pkg.storageFileName) : null;
    const fileStat = filePath ? await stat(filePath).catch(() => null) : null;

    if (!inspection || !filePath || !fileStat?.isFile()) {
      return new Response("File archive not found or invalid token", {
        status: 404,
        headers: { "Content-Type": "text/plain" },
      });
    }

    // Check 5-minute link expiration!
    if (inspection.isExpired) {
      return new Response(
        "⚠️ This secure download link has expired (5-minute validity limit exceeded). Please refresh or generate a fresh link from your portal.",
        {
          status: 410,
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "X-Download-Expired": "true",
          },
        }
      );
    }

    try {
      // ASCII-safe fallback name plus RFC 5987 name; quotes and control characters never reach the header.
      const asciiName = inspection.pkg.fileName.replace(/[^\x20-\x7E]|["\\]/g, "_");
      const headers = {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(inspection.pkg.fileName)}`,
        "Content-Length": fileStat.size.toString(),
        "Cache-Control": "no-cache, no-store, must-revalidate",
      };

      if (request.method === "HEAD") {
        return new Response(null, { status: 200, headers });
      }

      // Count the download (atomic increments), then stream from disk without buffering the file.
      await recordDownload(inspection.session.sessionToken);
      const body = Readable.toWeb(createReadStream(filePath)) as unknown as ReadableStream<Uint8Array>;
      return new Response(body, { status: 200, headers });
    } catch (err) {
      console.error("❌ Failed streaming zip download:", err);
      return new Response("Internal error streaming file download", {
        status: 500,
        headers: { "Content-Type": "text/plain" },
      });
    }
  }

  return null;
}
