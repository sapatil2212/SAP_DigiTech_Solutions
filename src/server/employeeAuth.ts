import { createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "crypto";
import type { Employee } from "@prisma/client";
import { getEnvVar } from "./emailService";
import type { EmployeeRole, OnboardingData, OnboardingStatus, PublicEmployee } from "../lib/employeeSchemas";

// Employee portal authentication. Separate cookie and signing key from the super-admin session, so an
// employee token can never be accepted by /api/admin/* (and vice versa).
export const EMPLOYEE_COOKIE = "sap_employee_session";
const SESSION_TTL_SECONDS = 12 * 60 * 60;

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ password hashing (scrypt, node:crypto only) ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

function scrypt(password: string, salt: Buffer, keylen: number, opts: ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keylen, opts, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, saltB64, keyB64] = stored.split("$");
  if (alg !== "scrypt" || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64url");
  const key = await scrypt(password, Buffer.from(saltB64, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 64 * 1024 * 1024,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

let dummyHash: Promise<string> | null = null;
/** Burns the same CPU as a real check so unknown emails are not distinguishable by timing. */
export async function verifyAgainstDummy(password: string): Promise<void> {
  dummyHash ??= hashPassword("dummy-password-for-timing");
  await verifyPassword(password, await dummyHash).catch(() => false);
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ signed session token ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
function signingKey(): Buffer | null {
  const configured = getEnvVar("EMPLOYEE_AUTH_SECRET");
  if (configured) return Buffer.from(configured, "utf-8");
  const base = getEnvVar("ADMIN_AUTH_SECRET") || getEnvVar("DATABASE_URL");
  if (!base) return null;
  return createHmac("sha256", "sap-digitech-employee-session-v1").update(base).digest();
}

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

export function issueEmployeeToken(employeeId: string): { token: string; maxAge: number } | null {
  const key = signingKey();
  if (!key) return null;
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = b64u(JSON.stringify({ sub: employeeId, exp, aud: "employee" }));
  const sig = b64u(createHmac("sha256", key).update(payload).digest());
  return { token: `${payload}.${sig}`, maxAge: SESSION_TTL_SECONDS };
}

export function verifyEmployeeToken(token: string): string | null {
  const key = signingKey();
  if (!key) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  try {
    const expected = createHmac("sha256", key).update(parts[0]).digest();
    const given = Buffer.from(parts[1], "base64url");
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    const { sub, exp, aud } = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf-8"));
    if (aud !== "employee" || typeof sub !== "string" || typeof exp !== "number") return null;
    return exp > Math.floor(Date.now() / 1000) ? sub : null;
  } catch {
    return null;
  }
}

export function readCookie(request: Request, name: string): string | null {
  const header = request.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0 && part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return null;
}

function isSecureContext(request: Request): boolean {
  const url = new URL(request.url);
  const proto = (request.headers.get("x-forwarded-proto") || "").split(",")[0].trim();
  if (url.protocol === "https:" || proto === "https") return true;
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
  return process.env.NODE_ENV === "production" && !local;
}

export function employeeCookie(request: Request, value: string, maxAge: number): string {
  const parts = [`${EMPLOYEE_COOKIE}=${value}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (isSecureContext(request)) parts.push("Secure");
  return parts.join("; ");
}

/** CSRF defence for state-changing requests: Origin (when sent) must match this host. */
export function isSameOrigin(request: Request): boolean {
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

export function clientIp(request: Request): string {
  const xff = request.headers.get("x-forwarded-for");
  return (xff?.split(",")[0] || "").trim().slice(0, 64) || "unknown";
}

/** Returns the signed-in employee row for this request, or null. */
export async function getEmployeeFromRequest(request: Request): Promise<Employee | null> {
  const cookie = readCookie(request, EMPLOYEE_COOKIE);
  const id = cookie ? verifyEmployeeToken(cookie) : null;
  if (!id) return null;
  const { prisma } = await import("./database/prisma");
  const employee = await prisma.employee.findUnique({ where: { id } });
  return employee && employee.isActive ? employee : null;
}

export function toPublicEmployee(e: Employee): PublicEmployee {
  return {
    id: e.id,
    employeeCode: e.employeeCode,
    email: e.email,
    fullName: e.fullName,
    phone: e.phone,
    department: e.department,
    designation: e.designation,
    role: e.role as EmployeeRole,
    isActive: e.isActive,
    territory: e.territory,
    joiningDate: e.joiningDate ? e.joiningDate.toISOString().slice(0, 10) : null,
    managerId: e.managerId,
    onboardingStatus: e.onboardingStatus as OnboardingStatus,
    onboardingData: (e.onboardingData ?? {}) as OnboardingData,
    onboardingSubmittedAt: e.onboardingSubmittedAt ? e.onboardingSubmittedAt.toISOString() : null,
  };
}

// ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ attempt throttle (in-memory, per process) ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬ÃƒÂ¢Ã¢â‚¬ÂÃ¢â€šÂ¬
export class Throttle {
  private hits = new Map<string, number[]>();
  constructor(
    private max: number,
    private windowMs: number,
  ) {}
  private recent(key: string): number[] {
    if (this.hits.size > 10_000) this.hits.clear();
    const now = Date.now();
    const arr = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    this.hits.set(key, arr);
    return arr;
  }
  /** Seconds until another attempt is allowed (0 = allowed). */
  retryAfter(key: string): number {
    const arr = this.recent(key);
    return arr.length >= this.max ? Math.max(1, Math.ceil((arr[0] + this.windowMs - Date.now()) / 1000)) : 0;
  }
  record(key: string) {
    this.recent(key).push(Date.now());
  }
  clear(key: string) {
    this.hits.delete(key);
  }
}
