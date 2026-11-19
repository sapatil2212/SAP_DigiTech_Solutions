import { createHash, createHmac, timingSafeEqual } from "crypto";
import { getEnvVar } from "./emailService";

// Super-admin authentication: credentials come from SUPER_ADMIN_EMAIL / SUPER_ADMIN_PASS.
// Sessions are HMAC-SHA256 signed tokens (node:crypto only) carried in an HttpOnly cookie.

export const SESSION_COOKIE = "sap_admin_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60;
const MAX_JSON_BYTES = 8 * 1024;

const baseHeaders = {
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...baseHeaders, ...extra } });
}

const err = (message: string, status: number, extra: Record<string, string> = {}) =>
  json({ error: message }, status, extra);

// ───────────── credentials & signing key ─────────────

const normalizeEmail = (v: string) => v.trim().toLowerCase();

function getCredentials(): { email: string; pass: string } | null {
  const email = normalizeEmail(getEnvVar("SUPER_ADMIN_EMAIL"));
  const pass = getEnvVar("SUPER_ADMIN_PASS");
  return email && pass ? { email, pass } : null;
}

// ADMIN_AUTH_SECRET when set. Otherwise a stable key derived from the super admin
// credentials with a fixed salt, so sessions survive restarts and are invalidated
// automatically when the credentials change.
function signingKey(creds: { email: string; pass: string }): Buffer {
  const configured = getEnvVar("ADMIN_AUTH_SECRET");
  if (configured) return Buffer.from(configured, "utf-8");
  return createHmac("sha256", "sap-digitech-admin-session-v1").update(`${creds.email}\0${creds.pass}`).digest();
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sha256 = (v: string) => createHash("sha256").update(v, "utf-8").digest();

function safeEqual(a: Buffer, b: Buffer): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function sign(data: string, creds: { email: string; pass: string }): Buffer {
  return createHmac("sha256", signingKey(creds)).update(data).digest();
}

function issueToken(creds: { email: string; pass: string }): { token: string; expiresAt: number } {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = b64u(JSON.stringify({ sub: creds.email, exp }));
  return { token: `${payload}.${b64u(sign(payload, creds))}`, expiresAt: exp * 1000 };
}

function verifyToken(token: string): { email: string } | null {
  const creds = getCredentials();
  if (!creds) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, signature] = parts;
  try {
    if (!safeEqual(sign(payload, creds), Buffer.from(signature, "base64url"))) return null;
    const { sub, exp } = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
    if (typeof exp !== "number" || exp <= Math.floor(Date.now() / 1000)) return null;
    if (typeof sub !== "string" || !safeEqual(sha256(sub), sha256(creds.email))) return null;
    return { email: creds.email };
  } catch {
    return null;
  }
}

// ───────────── request helpers ─────────────

function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

/** Returns the authenticated super admin for this request (cookie first, Bearer as fallback). */
export function getAdminSession(request: Request): { email: string } | null {
  const cookie = readCookie(request, SESSION_COOKIE);
  if (cookie) {
    const s = verifyToken(cookie);
    if (s) return s;
  }
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") || "");
  return m ? verifyToken(m[1]) : null;
}

/** CSRF defence for state-changing requests: Origin (when sent) must match this host. */
function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return request.headers.get("sec-fetch-site") !== "cross-site";
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = new Set<string>([new URL(request.url).host]);
  for (const h of [request.headers.get("host"), request.headers.get("x-forwarded-host")]) {
    if (h) hosts.add(h.split(",")[0].trim());
  }
  return hosts.has(originHost);
}

const isSafeMethod = (method: string) => method === "GET" || method === "HEAD" || method === "OPTIONS";

/**
 * Guard for admin endpoints. Returns a Response to send (401/403) when the request must be
 * rejected, or null when the caller is an authenticated super admin.
 */
export function requireAdmin(request: Request): Response | null {
  if (!isSafeMethod(request.method) && !isSameOrigin(request)) return err("Forbidden", 403);
  return getAdminSession(request) ? null : err("Unauthorized", 401);
}

function isSecureContext(request: Request): boolean {
  const url = new URL(request.url);
  const proto = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  if (url.protocol === "https:" || proto === "https") return true;
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  return process.env.NODE_ENV === "production" && !local;
}

function cookieHeader(request: Request, value: string, maxAge: number): string {
  const parts = [`${SESSION_COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (isSecureContext(request)) parts.push("Secure");
  return parts.join("; ");
}

// ───────────── login throttle ─────────────

const LOGIN_WINDOW = 15 * 60 * 1000;
const MAX_PER_IP = 5;
const MAX_PER_EMAIL = 5;
const MAX_GLOBAL = 30;
const MAP_CAP = 10_000;
const FAIL_DELAY_MS = 500;

const failsByIp = new Map<string, number[]>();
const failsByEmail = new Map<string, number[]>();
let failsGlobal: number[] = [];

function recent(map: Map<string, number[]>, key: string): number[] {
  if (map.size > MAP_CAP) map.clear();
  const now = Date.now();
  const arr = (map.get(key) || []).filter((t) => now - t < LOGIN_WINDOW);
  map.set(key, arr);
  return arr;
}

function clientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  return (xff?.split(",")[0] || "").trim().slice(0, 64) || "unknown";
}

function retryAfterSeconds(ip: string, email: string): number {
  const now = Date.now();
  failsGlobal = failsGlobal.filter((t) => now - t < LOGIN_WINDOW);
  const overs: number[] = [];
  const perIp = recent(failsByIp, ip);
  const perEmail = recent(failsByEmail, email);
  if (perIp.length >= MAX_PER_IP) overs.push(perIp[0] + LOGIN_WINDOW - now);
  if (perEmail.length >= MAX_PER_EMAIL) overs.push(perEmail[0] + LOGIN_WINDOW - now);
  if (failsGlobal.length >= MAX_GLOBAL) overs.push(failsGlobal[0] + LOGIN_WINDOW - now);
  return overs.length ? Math.max(1, Math.ceil(Math.max(...overs) / 1000)) : 0;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────────── /api/auth router ─────────────

export async function handleAuthApi(request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/api/auth" && !path.startsWith("/api/auth/")) return null;

  try {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    }
    if (path === "/api/auth/session") {
      if (request.method !== "GET") return err("Method not allowed", 405);
      const session = getAdminSession(request);
      return json({ authenticated: !!session, email: session?.email ?? null, configured: !!getCredentials() });
    }
    if (path === "/api/auth/login") {
      if (request.method !== "POST") return err("Method not allowed", 405);
      if (!isSameOrigin(request)) return err("Forbidden", 403);
      return await handleLogin(request);
    }
    if (path === "/api/auth/logout") {
      if (request.method !== "POST") return err("Method not allowed", 405);
      if (!isSameOrigin(request)) return err("Forbidden", 403);
      return json({ success: true }, 200, { "Set-Cookie": cookieHeader(request, "", 0) });
    }
    return err("Not found", 404);
  } catch (e) {
    console.error("Auth API error:", e);
    return err("Internal server error", 500);
  }
}

async function handleLogin(request: Request): Promise<Response> {
  const creds = getCredentials();
  if (!creds) {
    return err("Admin login is not configured. Set SUPER_ADMIN_EMAIL and SUPER_ADMIN_PASS in the server environment and restart the server.", 503);
  }

  const raw = await request.text();
  if (raw.length > MAX_JSON_BYTES) return err("Request body too large", 413);
  let body: any;
  try {
    body = JSON.parse(raw);
  } catch {
    return err("Invalid JSON body", 400);
  }
  const email = typeof body?.email === "string" ? normalizeEmail(body.email).slice(0, 254) : "";
  const password = typeof body?.password === "string" ? body.password.slice(0, 1024) : "";
  if (!email || !password) return err("Email and password are required", 400);

  const ip = clientIp(request);
  const retry = retryAfterSeconds(ip, email);
  if (retry > 0) {
    return err("Too many failed attempts. Please try again later.", 429, { "Retry-After": String(retry) });
  }

  // Both comparisons always run; hashing makes the buffers equal length for timingSafeEqual.
  const emailOk = timingSafeEqual(sha256(email), sha256(creds.email));
  const passOk = timingSafeEqual(sha256(password), sha256(creds.pass));
  if (!(emailOk && passOk)) {
    const now = Date.now();
    failsGlobal.push(now);
    recent(failsByIp, ip).push(now);
    recent(failsByEmail, email).push(now);
    await sleep(FAIL_DELAY_MS);
    return err("Invalid email or password", 401);
  }

  failsByIp.delete(ip);
  failsByEmail.delete(email);
  const { token, expiresAt } = issueToken(creds);
  return json(
    { authenticated: true, email: creds.email, expiresAt },
    200,
    { "Set-Cookie": cookieHeader(request, token, SESSION_TTL_SECONDS) },
  );
}
