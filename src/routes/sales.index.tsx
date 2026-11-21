import { createFileRoute } from "@tanstack/react-router";
import { SalesDashboard } from "@/components/employee/SalesDashboard";

export const Route = createFileRoute("/sales/")({ component: SalesOverview });

function SalesOverview() {
  const { employee } = Route.useRouteContext();
  return (
    <div className="mx-auto max-w-7xl">
      {employee.onboardingStatus !== "submitted" && (
        <a href="/onboarding" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-[#FF6B00]/30 bg-[#FF6B00]/5 px-3.5 py-2 text-xs text-[#1B2240]">
          <span>Your onboarding is not complete yet. HR and IT need it to prepare your workspace.</span>
          <span className="font-semibold text-[#FF6B00]">Continue →</span>
        </a>
      )}
      <SalesDashboard firstName={employee.fullName.split(" ")[0]} />
    </div>
  );
}