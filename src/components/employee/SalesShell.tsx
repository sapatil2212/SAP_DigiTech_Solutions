import { Link } from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { ClipboardList, LayoutDashboard, LogOut, Menu, UserCircle, Users, X } from "lucide-react";
import { employeeLogout } from "./EmployeeHeader";
import type { PublicEmployee } from "@/lib/employeeSchemas";

interface NavItem {
  to: "/sales" | "/sales/team" | "/sales/profile";
  label: string;
  icon: typeof LayoutDashboard;
  managerOnly?: boolean;
  exact?: boolean;
}

// Modules are added here as each phase ships. Only working pages are listed.
const NAV: NavItem[] = [
  { to: "/sales", label: "Overview", icon: LayoutDashboard, exact: true },
  { to: "/sales/team", label: "My team", icon: Users, managerOnly: true },
  { to: "/sales/profile", label: "My profile", icon: UserCircle },
];

const link =
  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100 [&.active]:bg-[#FF6B00]/10 [&.active]:text-[#1B2240] [&.active]:font-semibold";

export function SalesShell({ employee, children }: { employee: PublicEmployee; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const items = NAV.filter((n) => !n.managerOnly || employee.role === "manager");

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const sidebar = (
    <div className="flex h-full flex-col">
      <Link to="/" className="flex items-center gap-2 px-4 py-4" onClick={() => setOpen(false)}>
        <img src="/logo/sap_logo.png" alt="SAP DigiTech Solutions" className="h-7 w-auto" />
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Sales</span>
      </Link>
      <nav className="flex-1 space-y-0.5 px-2" aria-label="Sales navigation">
        {items.map((n) => (
          <Link key={n.to} to={n.to} activeOptions={{ exact: !!n.exact }} className={link} onClick={() => setOpen(false)}>
            <n.icon className="size-4" /> {n.label}
          </Link>
        ))}
        <Link to="/onboarding" className={link} onClick={() => setOpen(false)}>
          <ClipboardList className="size-4" /> Onboarding
          {employee.onboardingStatus !== "submitted" && <span className="ml-auto size-1.5 rounded-full bg-[#FF6B00]" aria-label="Pending" />}
        </Link>
      </nav>
      <div className="border-t border-slate-100 p-3">
        <p className="truncate text-[13px] font-semibold text-[#1B2240]">{employee.fullName}</p>
        <p className="truncate text-[11px] text-slate-500">
          {employee.employeeCode} · {employee.role === "manager" ? "Sales Manager" : "Sales Executive"}
        </p>
        <button
          onClick={employeeLogout}
          className="mt-2 inline-flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100"
        >
          <LogOut className="size-3.5" /> Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 lg:grid lg:grid-cols-[14.5rem_minmax(0,1fr)]">
      <aside className="sticky top-0 hidden h-screen border-r border-slate-200 bg-white lg:block">{sidebar}</aside>

      <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-2.5 lg:hidden">
        <img src="/logo/sap_logo.png" alt="SAP DigiTech Solutions" className="h-7 w-auto" />
        <button onClick={() => setOpen(true)} aria-label="Open menu" aria-expanded={open} className="cursor-pointer rounded-lg p-2 text-slate-600 hover:bg-slate-100">
          <Menu className="size-5" />
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-64 bg-white shadow-xl">
            <button onClick={() => setOpen(false)} aria-label="Close menu" className="absolute right-2 top-3 cursor-pointer rounded-lg p-1.5 text-slate-500 hover:bg-slate-100">
              <X className="size-4" />
            </button>
            {sidebar}
          </div>
        </div>
      )}

      <main className="min-w-0 px-4 py-5 sm:px-6">{children}</main>
    </div>
  );
}
