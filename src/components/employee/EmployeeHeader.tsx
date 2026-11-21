import { Link } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { dashboardKindFor, type PublicEmployee } from "@/lib/employeeSchemas";

export async function employeeLogout() {
  try {
    await fetch("/api/employee/logout", { method: "POST", credentials: "same-origin" });
  } finally {
    window.location.assign("/login");
  }
}

export function EmployeeHeader({ employee }: { employee: PublicEmployee }) {
  const hasDashboard = dashboardKindFor(employee) === "sales";
  const pending = employee.onboardingStatus !== "submitted";
  const link = "rounded-md px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100 [&.active]:bg-[#FF6B00]/10 [&.active]:text-[#1B2240]";
  return (
    <header className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
        <div className="flex items-center gap-5">
          <Link to="/" className="flex items-center gap-2">
            <img src="/logo/sap_logo.png" alt="SAP DigiTech Solutions" className="h-7 w-auto" />
          </Link>
          <nav className="flex items-center gap-1" aria-label="Employee portal">
            {hasDashboard && (
              <Link to="/sales" className={link}>
                Dashboard
              </Link>
            )}
            <Link to="/onboarding" className={link}>
              Onboarding
              {pending && <span className="ml-1.5 inline-block size-1.5 rounded-full bg-[#FF6B00] align-middle" aria-label="Pending" />}
            </Link>
          </nav>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden text-right sm:block">
            <p className="text-[13px] font-semibold leading-tight text-[#1B2240]">{employee.fullName}</p>
            <p className="text-[11px] text-slate-500">
              {employee.employeeCode} · {employee.designation}
            </p>
          </div>
          <button
            type="button"
            onClick={employeeLogout}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100"
          >
            <LogOut className="size-3.5" /> Sign out
          </button>
        </div>
      </div>
    </header>
  );
}
