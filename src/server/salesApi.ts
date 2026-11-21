import { getEmployeeFromRequest } from "./employeeAuth";
import { isSameOrigin } from "./employeeAuth";
import { canManageTeam, isSalesRole, visibleScope, type SalesActor } from "../lib/salesPermissions";

// /api/sales/*: sales-portal endpoints for signed-in sales executives and managers.
// Every handler resolves the actor from the session cookie and applies visibleScope() server-side.

const headers = { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
const err = (message: string, status: number) => json({ error: message }, status);

export async function handleSalesApi(request: Request): Promise<Response | null> {
  const path = new URL(request.url).pathname.replace(/\/+$/, "");
  if (path !== "/api/sales" && !path.startsWith("/api/sales/")) return null;

  try {
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
    if (request.method !== "GET" && request.method !== "HEAD" && !isSameOrigin(request)) return err("Forbidden", 403);

    const employee = await getEmployeeFromRequest(request);
    if (!employee) return err("Unauthorized", 401);
    if (!isSalesRole(employee.role)) return err("The sales portal is not available for your role", 403);
    const actor: SalesActor = { kind: "employee", id: employee.id, role: employee.role as "executive" | "manager", label: employee.email };

    const { prisma } = await import("./database/prisma");
    const seg = path.split("/").slice(3);

    // GET /api/sales/team : direct reports with lead statistics (managers only)
    if (seg[0] === "team" && request.method === "GET") {
      if (!canManageTeam(actor)) return err("Only sales managers can view a team", 403);
      const members = await prisma.employee.findMany({
        where: { managerId: employee.id },
        orderBy: { fullName: "asc" },
        select: { id: true, employeeCode: true, fullName: true, email: true, phone: true, designation: true, territory: true, isActive: true, lastLoginAt: true },
      });
      const scope = visibleScope(actor, members.map((m) => m.id));
      const ids = scope.all ? [] : scope.employeeIds.filter((i) => i !== employee.id);
      const groups = ids.length
        ? await prisma.salesLead.groupBy({ by: ["employeeId", "stage"], where: { employeeId: { in: ids } }, _count: { _all: true }, _sum: { value: true } })
        : [];
      return json({
        members: members.map((m) => {
          const g = groups.filter((x) => x.employeeId === m.id);
          const val = (pred: (s: string) => boolean) => g.filter((x) => pred(x.stage)).reduce((s, x) => s + Number(x._sum.value ?? 0), 0);
          return {
            ...m,
            lastLoginAt: m.lastLoginAt ? m.lastLoginAt.toISOString() : null,
            leadCount: g.reduce((s, x) => s + x._count._all, 0),
            openPipeline: val((s) => s !== "Won" && s !== "Lost"),
            wonValue: val((s) => s === "Won"),
          };
        }),
      });
    }

    // GET /api/sales/me : profile including manager name
    if (seg[0] === "me" && request.method === "GET") {
      const manager = employee.managerId
        ? await prisma.employee.findUnique({ where: { id: employee.managerId }, select: { fullName: true, email: true } })
        : null;
      return json({ manager });
    }

    return err("Not found", 404);
  } catch (e) {
    console.error("Sales API error:", e instanceof Error ? e.name : "error");
    return err("Internal server error", 500);
  }
}
