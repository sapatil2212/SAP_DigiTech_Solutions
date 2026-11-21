import { test } from "node:test";
import assert from "node:assert/strict";
import { canSeeEmployee, scopeWhere, validManagerAssignment, visibleScope, type SalesActor } from "./salesPermissions";
import { dashboardKindFor, homePathFor, initialRoleFor, passwordSchema } from "./employeeSchemas";

const exec: SalesActor = { kind: "employee", id: "e1", role: "executive", label: "e1@x.com" };
const mgr: SalesActor = { kind: "employee", id: "m1", role: "manager", label: "m1@x.com" };
const staff: SalesActor = { kind: "employee", id: "s1", role: "staff", label: "s1@x.com" };
const admin: SalesActor = { kind: "admin", id: "super-admin", label: "admin@x.com" };

test("executive sees only their own records", () => {
  const scope = visibleScope(exec, ["e2", "e3"]);
  assert.equal(canSeeEmployee(scope, "e1"), true);
  assert.equal(canSeeEmployee(scope, "e2"), false);
  assert.deepEqual(scopeWhere(scope), { employeeId: { in: ["e1"] } });
});

test("manager sees self and direct reports only", () => {
  const scope = visibleScope(mgr, ["e1", "e2"]);
  assert.equal(canSeeEmployee(scope, "m1"), true);
  assert.equal(canSeeEmployee(scope, "e2"), true);
  assert.equal(canSeeEmployee(scope, "e9"), false);
});

test("super admin sees everything; general staff see nothing", () => {
  assert.equal(canSeeEmployee(visibleScope(admin, []), "anyone"), true);
  assert.deepEqual(scopeWhere(visibleScope(admin, [])), {});
  assert.equal(canSeeEmployee(visibleScope(staff, ["e1"]), "s1"), false);
});

test("manager assignment rules", () => {
  const ok = { id: "m1", role: "manager", isActive: true };
  assert.equal(validManagerAssignment({ id: "e1" }, null), true);
  assert.equal(validManagerAssignment({ id: "e1" }, ok), true);
  assert.equal(validManagerAssignment({ id: "m1" }, ok), false, "no self-management");
  assert.equal(validManagerAssignment({ id: "e1" }, { ...ok, isActive: false }), false);
  assert.equal(validManagerAssignment({ id: "e1" }, { ...ok, role: "executive" }), false);
});

test("role routing", () => {
  assert.equal(initialRoleFor("Sales", "Intern"), "executive");
  assert.equal(initialRoleFor("Engineering", "Account Executive"), "executive");
  assert.equal(initialRoleFor("Engineering", "Developer"), "staff");
  assert.equal(homePathFor({ role: "manager" }), "/sales");
  assert.equal(homePathFor({ role: "staff" }), "/onboarding");
  assert.equal(dashboardKindFor({ role: "executive" }), "sales");
});

test("password policy", () => {
  assert.equal(passwordSchema.safeParse("Short1a").success, false);
  assert.equal(passwordSchema.safeParse("alllowercase123").success, false);
  assert.equal(passwordSchema.safeParse("Str0ngPassw0rd").success, true);
});