import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { getEmployeeSession } from "@/api/employeeAuthFn";
import { SalesShell } from "@/components/employee/SalesShell";
import { dashboardKindFor } from "@/lib/employeeSchemas";

export const Route = createFileRoute("/sales")({
  beforeLoad: async () => {
    const { employee } = await getEmployeeSession();
    if (!employee) throw redirect({ to: "/login" });
    if (dashboardKindFor(employee) !== "sales") throw redirect({ to: "/onboarding" });
    return { employee };
  },
  component: SalesLayout,
  head: () => ({
    meta: [{ title: "Sales Portal — SAP DigiTech Solutions" }, { name: "robots", content: "noindex, nofollow" }],
  }),
});

function SalesLayout() {
  const { employee } = Route.useRouteContext();
  return (
    <SalesShell employee={employee}>
      <Outlet />
    </SalesShell>
  );
}