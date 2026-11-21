import type { EmployeeRole } from "./employeeSchemas";

// Pure permission rules for the sales module. Used by every /api/sales/* handler (server-side
// enforcement) and covered by automated tests. The UI may hide things, but never relies on this alone.

export type SalesActor =
  | { kind: "admin"; id: "super-admin"; label: string }
  | { kind: "employee"; id: string; role: EmployeeRole; label: string };

export const isSalesRole = (role: EmployeeRole | string): role is "executive" | "manager" =>
  role === "executive" || role === "manager";

export type Scope = { all: true } | { all: false; employeeIds: string[] };

/**
 * Which employees' records an actor may see.
 * Super admin: everyone. Manager: self plus direct reports. Executive: self only. Staff: nobody.
 */
export function visibleScope(actor: SalesActor, teamIds: string[]): Scope {
  if (actor.kind === "admin") return { all: true };
  if (actor.role === "manager") return { all: false, employeeIds: [actor.id, ...teamIds.filter((i) => i !== actor.id)] };
  if (actor.role === "executive") return { all: false, employeeIds: [actor.id] };
  return { all: false, employeeIds: [] };
}

export function canSeeEmployee(scope: Scope, employeeId: string): boolean {
  return scope.all || scope.employeeIds.includes(employeeId);
}

/** Prisma `where` fragment restricting `employeeId`-style columns to the actor's scope. */
export function scopeWhere(scope: Scope): { employeeId?: { in: string[] } } {
  return scope.all ? {} : { employeeId: { in: scope.employeeIds } };
}

/** A manager may only be assigned to an active manager, and never to themselves. */
export function validManagerAssignment(
  employee: { id: string },
  manager: { id: string; role: string; isActive: boolean } | null,
): boolean {
  if (!manager) return true;
  return manager.id !== employee.id && manager.role === "manager" && manager.isActive;
}

export const canManageTeam = (actor: SalesActor) => actor.kind === "admin" || actor.role === "manager";
