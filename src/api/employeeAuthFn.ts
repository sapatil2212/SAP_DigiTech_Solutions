import { createServerFn } from "@tanstack/react-start";
import type { PublicEmployee } from "../lib/employeeSchemas";

// Read-only session check used by route beforeLoad (SSR and client navigation).
// Sign-in, sign-up and logout go through /api/employee/*.
export const getEmployeeSession = createServerFn({ method: "GET" }).handler(
  async (): Promise<{ employee: PublicEmployee | null }> => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { getEmployeeFromRequest, toPublicEmployee } = await import("../server/employeeAuth");
    try {
      const employee = await getEmployeeFromRequest(getRequest());
      return { employee: employee ? toPublicEmployee(employee) : null };
    } catch (e) {
      console.error("Employee session lookup failed:", e instanceof Error ? e.name : "error");
      return { employee: null };
    }
  },
);
