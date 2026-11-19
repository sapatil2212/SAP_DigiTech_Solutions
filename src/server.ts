import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { handleRazorpayWebhook } from "./server/razorpayWebhook";
import { handleStorageApi } from "./server/storageApi";
import { handleAuthApi } from "./server/adminAuth";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

// Explicit idempotent seeding of the default public payment links (no longer done on reads).
// Fire-and-forget: a failure is logged and retried on first payment/product API use.
void import("./server/modules/payments/paymentLinks.repository")
  .then((m) => m.ensureSeeded())
  .catch((err) => console.error("payment link seeding failed:", err instanceof Error ? err.name : "error"));

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/razorpay-webhook") {
        return await handleRazorpayWebhook(request);
      }
      if (url.pathname === "/api/health" && request.method === "GET") {
        try {
          const { prisma } = await import("./server/database/prisma");
          await prisma.$queryRaw`SELECT 1`;
          return Response.json({ ok: true, db: "up" });
        } catch (err) {
          console.error("health check failed:", err instanceof Error ? err.name : "error");
          return Response.json({ ok: false, db: "down" }, { status: 503 });
        }
      }
      if (url.pathname.startsWith("/api/auth")) {
        const authResponse = await handleAuthApi(request);
        if (authResponse) return authResponse;
      }
      const storageResponse = await handleStorageApi(request);
      if (storageResponse) {
        return storageResponse;
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
