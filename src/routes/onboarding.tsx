import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { getEmployeeSession } from "@/api/employeeAuthFn";
import { EmployeeHeader } from "@/components/employee/EmployeeHeader";
import { OnboardingComplete, OnboardingWizard } from "@/components/employee/OnboardingWizard";

export const Route = createFileRoute("/onboarding")({
  beforeLoad: async () => {
    const { employee } = await getEmployeeSession();
    if (!employee) throw redirect({ to: "/login" });
    return { employee };
  },
  component: OnboardingPage,
  head: () => ({
    meta: [{ title: "Employee Onboarding — SAP DigiTech Solutions" }, { name: "robots", content: "noindex, nofollow" }],
  }),
});

function OnboardingPage() {
  const { employee: initial } = Route.useRouteContext();
  const [employee, setEmployee] = useState(initial);

  return (
    <main className="min-h-screen bg-slate-50">
      <EmployeeHeader employee={employee} />
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        {employee.onboardingStatus === "submitted" ? (
          <OnboardingComplete employee={employee} />
        ) : (
          <>
            <div className="mb-5">
              <h1 className="text-xl font-bold tracking-tight text-[#1B2240]">Welcome, {employee.fullName.split(" ")[0]}</h1>
              <p className="mt-0.5 text-xs text-slate-500">Complete these steps before your start date. Progress is saved at each step.</p>
            </div>
            <OnboardingWizard initial={employee} onChange={setEmployee} />
          </>
        )}
      </div>
    </main>
  );
}
