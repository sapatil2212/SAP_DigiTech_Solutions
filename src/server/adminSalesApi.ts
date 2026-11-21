import { randomBytes, randomUUID } from "crypto";
import { Prisma, type Employee } from "@prisma/client";
import { getAdminSession } from "./adminAuth";
import { newEmployeeCode } from "./employeeApi";
import { hashPassword } from "./employeeAuth";
import { writeAudit } from "./audit";
import { adminEmployeeCreateSchema, adminEmployeeUpdateSchema, type SalesEmployeeRow } from "../lib/salesSchemas";
import { validManagerAssignment, type SalesActor } from "../lib/salesPermissions";

// /api/admin/sales/*: super-admin management of the sales team. The /api/admin/* guard in
// storageApi.ts has already verified the super-admin session and same-origin for writes.

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const err = (message: string, status: number, extra: Record<string, unknown> = {}) => json({ error: message, ...extra }, status);

const SALES_ROLES = ["executive", "manager"];

function tempPassword(): string {
  // Guaranteed to satisfy passwordSchema: upper + lower + digit, 14 chars.
  const b = randomBytes(12).toString("base64url").replace(/[-_]/g, "x");
  return `Aa1${b.slice(0, 11)}`;
}

async function readBody(request: Request): Promise<unknown> {
  const raw = await request.text();
  if (raw.length > 16 * 1024) throw new Error("too-large");
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function pub(e: Employee, managerName: string | null, stats: { leadCount: number; openPipeline: number; wonValue: number }): SalesEmployeeRow {
  return {
    id: e.id,
    employeeCode: e.employeeCode,
    fullName: e.fullName,
    email: e.email,
    phone: e.phone,
    department: e.department,
    designation: e.designation,
    role: e.role,
    isActive: e.isActive,
    territory: e.territory,
    joiningDate: e.joiningDate ? e.joiningDate.toISOString().slice(0, 10) : null,
    managerId: e.managerId,
    managerName,
    lastLoginAt: e.lastLoginAt ? e.lastLoginAt.toISOString() : null,
    ...stats,
  };
}

async function leadStats(ids: string[]) {
  const { prisma } = await import("./database/prisma");
  const rows = ids.length
    ? await prisma.salesLead.groupBy({ by: ["employeeId", "stage"], where: { employeeId: { in: ids } }, _count: { _all: true }, _sum: { value: true } })
    : [];
  const map = new Map<string, { leadCount: number; openPipeline: number; wonValue: number }>();
  for (const r of rows) {
    const s = map.get(r.employeeId) ?? { leadCount: 0, openPipeline: 0, wonValue: 0 };
    const v = Number(r._sum.value ?? 0);
    s.leadCount += r._count._all;
    if (r.stage === "Won") s.wonValue += v;
    else if (r.stage !== "Lost") s.openPipeline += v;
    map.set(r.employeeId, s);
  }
  return (id: string) => map.get(id) ?? { leadCount: 0, openPipeline: 0, wonValue: 0 };
}

export async function handleAdminSalesApi(request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/api/admin/sales" && !path.startsWith("/api/admin/sales/")) return null;

  const session = getAdminSession(request);
  if (!session) return err("Unauthorized", 401);
  const actor: SalesActor = { kind: "admin", id: "super-admin", label: session.email };
  const { prisma } = await import("./database/prisma");
  const seg = path.split("/").slice(4); // after /api/admin/sales
  const method = request.method;

  try {
    if (seg[0] === "overview" && method === "GET") {
      const [sales, active, managers] = await Promise.all([
        prisma.employee.count({ where: { role: { in: SALES_ROLES } } }),
        prisma.employee.count({ where: { role: { in: SALES_ROLES }, isActive: true } }),
        prisma.employee.count({ where: { role: "manager", isActive: true } }),
      ]);
      const groups = await prisma.salesLead.groupBy({ by: ["stage"], _count: { _all: true }, _sum: { value: true } });
      let totalLeads = 0, openPipeline = 0, wonValue = 0, won = 0, lost = 0;
      for (const g of groups) {
        const v = Number(g._sum.value ?? 0);
        totalLeads += g._count._all;
        if (g.stage === "Won") { wonValue += v; won += g._count._all; }
        else if (g.stage === "Lost") lost += g._count._all;
        else openPipeline += v;
      }
      const leaders = await prisma.salesLead.groupBy({ by: ["employeeId"], where: { stage: "Won" }, _sum: { value: true }, _count: { _all: true }, orderBy: { _sum: { value: "desc" } }, take: 5 });
      const names = await prisma.employee.findMany({ where: { id: { in: leaders.map((l) => l.employeeId) } }, select: { id: true, fullName: true } });
      return json({
        totalExecutives: sales,
        activeExecutives: active,
        activeManagers: managers,
        totalLeads,
        openPipeline,
        wonValue,
        wonDeals: won,
        lostDeals: lost,
        topPerformers: leaders.map((l) => ({
          employeeId: l.employeeId,
          name: names.find((n) => n.id === l.employeeId)?.fullName ?? "Unknown",
          revenue: Number(l._sum.value ?? 0),
          deals: l._count._all,
        })),
      });
    }

    if (seg[0] !== "employees") return err("Not found", 404);

    // GET /employees
    if (seg.length === 1 && method === "GET") {
      const u = new URL(request.url);
      const q = (u.searchParams.get("q") ?? "").trim().slice(0, 100);
      const role = u.searchParams.get("role") ?? "";
      const status = u.searchParams.get("status") ?? "";
      const page = Math.max(1, Number(u.searchParams.get("page")) || 1);
      const pageSize = Math.min(100, Math.max(1, Number(u.searchParams.get("pageSize")) || 20));
      const where: Prisma.EmployeeWhereInput = {
        role: SALES_ROLES.includes(role) ? role : { in: SALES_ROLES },
        ...(status === "active" ? { isActive: true } : status === "inactive" ? { isActive: false } : {}),
        ...(q ? { OR: [{ fullName: { contains: q } }, { email: { contains: q } }, { employeeCode: { contains: q } }, { territory: { contains: q } }] } : {}),
      };
      const [total, rows] = await Promise.all([
        prisma.employee.count({ where }),
        prisma.employee.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize, include: { manager: { select: { fullName: true } } } }),
      ]);
      const stats = await leadStats(rows.map((r) => r.id));
      return json({ total, page, pageSize, employees: rows.map((r) => pub(r, r.manager?.fullName ?? null, stats(r.id))) });
    }

    // POST /employees
    if (seg.length === 1 && method === "POST") {
      const parsed = adminEmployeeCreateSchema.safeParse(await readBody(request));
      if (!parsed.success) return err(parsed.error.issues[0]?.message ?? "Invalid input", 400, { fields: Object.fromEntries(parsed.error.issues.map((i) => [i.path.join("."), i.message])) });
      const d = parsed.data;
      if (d.managerId) {
        const mgr = await prisma.employee.findUnique({ where: { id: d.managerId } });
        if (!validManagerAssignment({ id: "new" }, mgr)) return err("The selected manager must be an active sales manager", 400);
      }
      const password = tempPassword();
      try {
        const e = await prisma.employee.create({
          data: {
            id: randomUUID(),
            employeeCode: await newEmployeeCode(),
            email: d.email,
            passwordHash: await hashPassword(password),
            fullName: d.fullName,
            phone: d.phone,
            department: d.department,
            designation: d.designation,
            employmentType: "Full-time",
            role: d.role,
            managerId: d.managerId ?? null,
            territory: d.territory || null,
            joiningDate: d.joiningDate ? new Date(`${d.joiningDate}T00:00:00.000Z`) : null,
            onboardingData: {},
          },
        });
        await writeAudit(actor, "employee.create", "employee", e.id, { role: d.role, email: d.email });
        return json({ employee: pub(e, null, { leadCount: 0, openPipeline: 0, wonValue: 0 }), temporaryPassword: password }, 201);
      } catch (e) {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return err("An employee with this email already exists", 409);
        throw e;
      }
    }

    const id = seg[1] ?? "";
    if (!/^[0-9a-f-]{36}$/i.test(id)) return err("Not found", 404);
    const target = await prisma.employee.findUnique({ where: { id }, include: { manager: { select: { fullName: true } } } });
    if (!target) return err("Employee not found", 404);

    // GET /employees/:id  (profile + performance + audit trail)
    if (seg.length === 2 && method === "GET") {
      const stats = await leadStats([id]);
      const [audit, byStage, team] = await Promise.all([
        prisma.auditLog.findMany({ where: { entity: "employee", entityId: id }, orderBy: { createdAt: "desc" }, take: 30 }),
        prisma.salesLead.groupBy({ by: ["stage"], where: { employeeId: id }, _count: { _all: true }, _sum: { value: true } }),
        prisma.employee.findMany({ where: { managerId: id }, select: { id: true, fullName: true, isActive: true } }),
      ]);
      return json({
        employee: pub(target, target.manager?.fullName ?? null, stats(id)),
        onboardingStatus: target.onboardingStatus,
        byStage: byStage.map((s) => ({ stage: s.stage, count: s._count._all, value: Number(s._sum.value ?? 0) })),
        team,
        audit: audit.map((a) => ({ id: a.id, action: a.action, actor: a.actorLabel, meta: a.meta, createdAt: a.createdAt.toISOString() })),
      });
    }

    // PATCH /employees/:id
    if (seg.length === 2 && method === "PATCH") {
      const parsed = adminEmployeeUpdateSchema.safeParse(await readBody(request));
      if (!parsed.success) return err(parsed.error.issues[0]?.message ?? "Invalid input", 400);
      const d = parsed.data;
      if (d.managerId !== undefined && d.managerId !== null) {
        const mgr = await prisma.employee.findUnique({ where: { id: d.managerId } });
        if (!validManagerAssignment(target, mgr)) return err("The selected manager must be an active sales manager", 400);
      }
      if (d.role && d.role !== "manager" && target.role === "manager") {
        const reports = await prisma.employee.count({ where: { managerId: id } });
        if (reports > 0) return err("Reassign this manager's team members before changing their role", 409);
      }
      const updated = await prisma.employee.update({
        where: { id },
        data: {
          ...(d.fullName !== undefined && { fullName: d.fullName }),
          ...(d.phone !== undefined && { phone: d.phone }),
          ...(d.department !== undefined && { department: d.department }),
          ...(d.designation !== undefined && { designation: d.designation }),
          ...(d.role !== undefined && { role: d.role }),
          ...(d.managerId !== undefined && { managerId: d.managerId }),
          ...(d.territory !== undefined && { territory: d.territory || null }),
          ...(d.joiningDate !== undefined && { joiningDate: d.joiningDate ? new Date(`${d.joiningDate}T00:00:00.000Z`) : null }),
          ...(d.isActive !== undefined && { isActive: d.isActive }),
        },
        include: { manager: { select: { fullName: true } } },
      });
      const action = d.isActive === false ? "employee.deactivate" : d.isActive === true && !target.isActive ? "employee.reactivate" : "employee.update";
      await writeAudit(actor, action, "employee", id, { changes: Object.keys(d), ...(d.role ? { role: d.role } : {}) });
      const stats = await leadStats([id]);
      return json({ employee: pub(updated, updated.manager?.fullName ?? null, stats(id)) });
    }

    // POST /employees/:id/reset-password
    if (seg.length === 3 && seg[2] === "reset-password" && method === "POST") {
      const password = tempPassword();
      await prisma.employee.update({ where: { id }, data: { passwordHash: await hashPassword(password) } });
      await writeAudit(actor, "employee.reset_password", "employee", id);
      return json({ temporaryPassword: password });
    }

    // DELETE /employees/:id : only when the employee owns no business data, otherwise deactivate.
    if (seg.length === 2 && method === "DELETE") {
      const [leads, reports] = await Promise.all([prisma.salesLead.count({ where: { employeeId: id } }), prisma.employee.count({ where: { managerId: id } })]);
      if (leads > 0 || reports > 0) {
        return err("This employee has sales records or team members. Deactivate the account to keep the data.", 409);
      }
      await prisma.employee.delete({ where: { id } });
      await writeAudit(actor, "employee.delete", "employee", id, { email: target.email });
      return json({ success: true });
    }

    return err("Method not allowed", 405);
  } catch (e) {
    if (e instanceof Error && e.message === "too-large") return err("Request body too large", 413);
    console.error("Admin sales API error:", e instanceof Error ? e.name : "error");
    return err("Internal server error", 500);
  }
}
