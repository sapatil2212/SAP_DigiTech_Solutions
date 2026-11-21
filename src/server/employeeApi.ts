import { randomInt, randomUUID, timingSafeEqual, createHash } from "crypto";
import { Prisma } from "@prisma/client";
import { getEnvVar } from "./emailService";
import {
  Throttle,
  clientIp,
  employeeCookie,
  getEmployeeFromRequest,
  hashPassword,
  isSameOrigin,
  issueEmployeeToken,
  toPublicEmployee,
  verifyAgainstDummy,
  verifyPassword,
} from "./employeeAuth";
import { sendEmployeeEmails } from "./employeeEmails";
import { handleLeadsApi } from "./salesLeadsApi";
import { initialRoleFor, isStepDataKey, loginSchema, passwordSchema, signupSchema, stepSchemas, type OnboardingData } from "../lib/employeeSchemas";

// /api/employee/*: employee signup, login, session and onboarding. Same-origin only (no CORS).
// Employees are stored in MySQL (employees table); passwords are scrypt hashes.

const MAX_JSON_BYTES = 32 * 1024;
const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, ...extra } });
}
const err = (message: string, status: number, extra: Record<string, string> = {}) => json({ error: message }, status, extra);

const loginFailsByIp = new Throttle(10, 15 * 60 * 1000);
const loginFailsByEmail = new Throttle(5, 15 * 60 * 1000);
const signupByIp = new Throttle(10, 60 * 60 * 1000);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const sha = (v: string) => createHash("sha256").update(v, "utf-8").digest();
const safeEqual = (a: string, b: string) => timingSafeEqual(sha(a), sha(b));

function allowedDomains(): string[] {
  return getEnvVar("EMPLOYEE_ALLOWED_EMAIL_DOMAINS")
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
}
const accessCode = () => getEnvVar("EMPLOYEE_SIGNUP_CODE");

async function readJson(request: Request): Promise<{ ok: true; body: any } | { ok: false; res: Response }> {
  const raw = await request.text();
  if (raw.length > MAX_JSON_BYTES) return { ok: false, res: err("Request body too large", 413) };
  try {
    return { ok: true, body: JSON.parse(raw) };
  } catch {
    return { ok: false, res: err("Invalid JSON body", 400) };
  }
}

function fieldErrors(error: import("zod").ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".") || "form";
    if (!out[key]) out[key] = issue.message;
  }
  return out;
}

export async function handleEmployeeApi(request: Request): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  if (path !== "/api/employee" && !path.startsWith("/api/employee/")) return null;

  try {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    const method = request.method;
    const stateChanging = method !== "GET" && method !== "HEAD";
    if (stateChanging && !isSameOrigin(request)) return err("Forbidden", 403);

    if (path === "/api/employee/config" && method === "GET") {
      return json({ requiresAccessCode: !!accessCode(), allowedEmailDomains: allowedDomains() });
    }
    if (path === "/api/employee/session" && method === "GET") {
      const emp = await getEmployeeFromRequest(request);
      return json({ authenticated: !!emp, employee: emp ? toPublicEmployee(emp) : null });
    }
    if (path === "/api/employee/signup" && method === "POST") return await handleSignup(request);
    if (path === "/api/employee/login" && method === "POST") return await handleLogin(request);
    if (path === "/api/employee/logout" && method === "POST") {
      return json({ success: true }, 200, { "Set-Cookie": employeeCookie(request, "", 0) });
    }
    if (path === "/api/employee/password" && method === "POST") return await handleChangePassword(request);
    if (path === "/api/employee/onboarding" && method === "PUT") return await handleSaveStep(request);
    if (path === "/api/employee/onboarding/submit" && method === "POST") return await handleSubmit(request);
    if (path === "/api/employee/leads" || path.startsWith("/api/employee/leads/")) return await handleLeadsApi(request, path);
    return err("Not found", 404);
  } catch (e) {
    console.error("Employee API error:", e instanceof Error ? e.name : "error");
    return err("Internal server error", 500);
  }
}

function sessionResponse(request: Request, status: number, employeeId: string, body: unknown): Response {
  const issued = issueEmployeeToken(employeeId);
  if (!issued) return err("Employee sign-in is not configured on the server", 503);
  return json(body, status, { "Set-Cookie": employeeCookie(request, issued.token, issued.maxAge) });
}

export async function newEmployeeCode(): Promise<string> {
  const { prisma } = await import("./database/prisma");
  for (let i = 0; i < 8; i++) {
    const code = `SAP-${randomInt(100000, 1000000)}`;
    if (!(await prisma.employee.findUnique({ where: { employeeCode: code }, select: { id: true } }))) return code;
  }
  throw new Error("could not allocate employee code");
}

async function handleSignup(request: Request): Promise<Response> {
  const ip = clientIp(request);
  const retry = signupByIp.retryAfter(ip);
  if (retry > 0) return err("Too many sign-up attempts. Please try again later.", 429, { "Retry-After": String(retry) });

  const parsedBody = await readJson(request);
  if (!parsedBody.ok) return parsedBody.res;
  const parsed = signupSchema.safeParse(parsedBody.body);
  if (!parsed.success) return json({ error: "Please correct the highlighted fields", fields: fieldErrors(parsed.error) }, 400);
  const input = parsed.data;
  signupByIp.record(ip);

  const code = accessCode();
  if (code && !safeEqual(input.accessCode ?? "", code)) {
    return json({ error: "The company access code is incorrect", fields: { accessCode: "The company access code is incorrect" } }, 403);
  }
  const domains = allowedDomains();
  if (domains.length && !domains.includes(input.email.split("@")[1] ?? "")) {
    const msg = `Use your company email address (${domains.map((d) => "@" + d).join(", ")})`;
    return json({ error: msg, fields: { email: msg } }, 400);
  }

  const { prisma } = await import("./database/prisma");
  const passwordHash = await hashPassword(input.password);
  try {
    const employee = await prisma.employee.create({
      data: {
        id: randomUUID(),
        employeeCode: await newEmployeeCode(),
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone,
        department: input.department,
        designation: input.designation,
        employmentType: "Full-time",
        role: initialRoleFor(input.department, input.designation),
        onboardingData: {},
        lastLoginAt: new Date(),
      },
    });
    const pub = toPublicEmployee(employee);
    void sendEmployeeEmails("welcome", pub, originOf(request));
    return sessionResponse(request, 201, employee.id, { authenticated: true, employee: pub });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return json({ error: "An account with this email already exists. Please sign in.", fields: { email: "This email is already registered" } }, 409);
    }
    throw e;
  }
}

const originOf = (request: Request) => new URL(request.url).origin;

async function handleLogin(request: Request): Promise<Response> {
  const parsedBody = await readJson(request);
  if (!parsedBody.ok) return parsedBody.res;
  const parsed = loginSchema.safeParse(parsedBody.body);
  if (!parsed.success) return err("Email and password are required", 400);
  const { email, password } = parsed.data;

  const ip = clientIp(request);
  const retry = Math.max(loginFailsByIp.retryAfter(ip), loginFailsByEmail.retryAfter(email));
  if (retry > 0) return err("Too many failed attempts. Please try again later.", 429, { "Retry-After": String(retry) });

  const { prisma } = await import("./database/prisma");
  const employee = await prisma.employee.findUnique({ where: { email } });
  const ok = employee ? await verifyPassword(password, employee.passwordHash).catch(() => false) : (await verifyAgainstDummy(password), false);
  if (!employee || !ok) {
    loginFailsByIp.record(ip);
    loginFailsByEmail.record(email);
    await sleep(400);
    return err("Invalid email or password", 401);
  }
  if (!employee.isActive) return err("This account has been deactivated. Please contact HR.", 403);
  loginFailsByEmail.clear(email);
  await prisma.employee.update({ where: { id: employee.id }, data: { lastLoginAt: new Date() } });
  return sessionResponse(request, 200, employee.id, { authenticated: true, employee: toPublicEmployee(employee) });
}

async function handleSaveStep(request: Request): Promise<Response> {
  const employee = await getEmployeeFromRequest(request);
  if (!employee) return err("Unauthorized", 401);
  if (employee.onboardingStatus === "submitted") return err("Onboarding has already been submitted", 409);

  const parsedBody = await readJson(request);
  if (!parsedBody.ok) return parsedBody.res;
  const step = String(parsedBody.body?.step ?? "");
  if (!isStepDataKey(step)) return err("Unknown onboarding step", 400);
  const parsed = stepSchemas[step].safeParse(parsedBody.body?.data);
  if (!parsed.success) return json({ error: "Please correct the highlighted fields", fields: fieldErrors(parsed.error) }, 400);

  const data = { ...((employee.onboardingData ?? {}) as Record<string, unknown>), [step]: parsed.data };
  const updated = await (await import("./database/prisma")).prisma.employee.update({
    where: { id: employee.id },
    data: {
      onboardingData: data as Prisma.InputJsonValue,
      onboardingStatus: "in_progress",
      ...(step === "policies" ? { policiesAcceptedAt: new Date() } : {}),
    },
  });
  return json({ employee: toPublicEmployee(updated) });
}

async function handleSubmit(request: Request): Promise<Response> {
  const employee = await getEmployeeFromRequest(request);
  if (!employee) return err("Unauthorized", 401);
  if (employee.onboardingStatus === "submitted") return err("Onboarding has already been submitted", 409);

  const data = (employee.onboardingData ?? {}) as OnboardingData;
  const missing = (Object.keys(stepSchemas) as Array<keyof typeof stepSchemas>).filter((k) => !data[k]);
  if (missing.length) return json({ error: "Complete every step before submitting", missing }, 400);

  const { prisma } = await import("./database/prisma");
  const updated = await prisma.employee.update({
    where: { id: employee.id },
    data: { onboardingStatus: "submitted", onboardingSubmittedAt: new Date() },
  });
  const pub = toPublicEmployee(updated);
  void sendEmployeeEmails("submitted", pub, originOf(request));
  return json({ employee: pub });
}

const passwordChangeThrottle = new Throttle(5, 15 * 60 * 1000);

async function handleChangePassword(request: Request): Promise<Response> {
  const employee = await getEmployeeFromRequest(request);
  if (!employee) return err("Unauthorized", 401);
  const retry = passwordChangeThrottle.retryAfter(employee.id);
  if (retry > 0) return err("Too many attempts. Please try again later.", 429, { "Retry-After": String(retry) });
  const parsedBody = await readJson(request);
  if (!parsedBody.ok) return parsedBody.res;
  const current = typeof parsedBody.body?.currentPassword === "string" ? parsedBody.body.currentPassword : "";
  const next = passwordSchema.safeParse(parsedBody.body?.newPassword);
  if (!next.success) return err(next.error.issues[0]?.message ?? "Invalid new password", 400);
  if (!(await verifyPassword(current, employee.passwordHash).catch(() => false))) {
    passwordChangeThrottle.record(employee.id);
    return err("Current password is incorrect", 403);
  }
  const { prisma } = await import("./database/prisma");
  await prisma.employee.update({ where: { id: employee.id }, data: { passwordHash: await hashPassword(next.data) } });
  return json({ success: true });
}
