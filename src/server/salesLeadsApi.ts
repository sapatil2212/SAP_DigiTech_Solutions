import { randomUUID } from "crypto";
import type { SalesLead } from "@prisma/client";
import { getEmployeeFromRequest } from "./employeeAuth";
import { leadSchema, type Lead } from "../lib/employeeSchemas";
import { isSalesRole } from "../lib/salesPermissions";

// /api/employee/leads[/:id]: CRUD for the signed-in sales executive's own leads.
// Every query is scoped by employeeId, so one employee can never read or change another's leads.

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const err = (message: string, status: number) => json({ error: message }, status);
const MAX_LEADS = 2000;

function toLead(l: SalesLead): Lead {
  return {
    id: l.id,
    name: l.name,
    company: l.company,
    phone: l.phone,
    email: l.email,
    source: l.source as Lead["source"],
    stage: l.stage as Lead["stage"],
    value: Number(l.value),
    nextFollowUp: l.nextFollowUp ? l.nextFollowUp.toISOString().slice(0, 10) : null,
    notes: l.notes,
    createdAt: l.createdAt.toISOString(),
    updatedAt: l.updatedAt.toISOString(),
  };
}

function toData(input: ReturnType<typeof leadSchema.parse>) {
  return {
    name: input.name,
    company: input.company ?? "",
    phone: input.phone ?? "",
    email: input.email ?? "",
    source: input.source,
    stage: input.stage,
    value: input.value,
    nextFollowUp: input.nextFollowUp ? new Date(`${input.nextFollowUp}T00:00:00.000Z`) : null,
    notes: input.notes ?? "",
  };
}

async function readBody(request: Request): Promise<unknown | undefined> {
  const raw = await request.text();
  if (raw.length > 8 * 1024) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export async function handleLeadsApi(request: Request, path: string): Promise<Response> {
  const employee = await getEmployeeFromRequest(request);
  if (!employee) return err("Unauthorized", 401);
  if (!isSalesRole(employee.role)) return err("The sales dashboard is not available for your role", 403);

  const { prisma } = await import("./database/prisma");
  const id = path.split("/")[4] ?? "";
  const method = request.method;

  if (!id) {
    if (method === "GET") {
      const rows = await prisma.salesLead.findMany({ where: { employeeId: employee.id }, orderBy: { updatedAt: "desc" }, take: MAX_LEADS });
      return json({ leads: rows.map(toLead) });
    }
    if (method === "POST") {
      const body = await readBody(request);
      const parsed = leadSchema.safeParse(body);
      if (!parsed.success) return err(parsed.error.issues[0]?.message ?? "Invalid lead", 400);
      if ((await prisma.salesLead.count({ where: { employeeId: employee.id } })) >= MAX_LEADS) return err("Lead limit reached", 409);
      const row = await prisma.salesLead.create({ data: { id: randomUUID(), employeeId: employee.id, ...toData(parsed.data) } });
      return json({ lead: toLead(row) }, 201);
    }
    return err("Method not allowed", 405);
  }

  if (!/^[0-9a-f-]{36}$/i.test(id)) return err("Not found", 404);
  const owned = await prisma.salesLead.findFirst({ where: { id, employeeId: employee.id }, select: { id: true } });
  if (!owned) return err("Lead not found", 404);

  if (method === "PUT") {
    const body = await readBody(request);
    const parsed = leadSchema.safeParse(body);
    if (!parsed.success) return err(parsed.error.issues[0]?.message ?? "Invalid lead", 400);
    const row = await prisma.salesLead.update({ where: { id }, data: toData(parsed.data) });
    return json({ lead: toLead(row) });
  }
  if (method === "DELETE") {
    await prisma.salesLead.delete({ where: { id } });
    return json({ success: true });
  }
  return err("Method not allowed", 405);
}
