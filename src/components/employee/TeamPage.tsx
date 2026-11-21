import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Loader2, Users } from "lucide-react";

interface Member {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  designation: string;
  territory: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  leadCount: number;
  openPipeline: number;
  wonValue: number;
}

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

export function TeamPage() {
  const [members, setMembers] = useState<Member[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback(async () => {
    setState("loading");
    try {
      const res = await fetch("/api/sales/team", { credentials: "same-origin" });
      if (res.status === 401) return void window.location.assign("/login");
      if (!res.ok) throw new Error();
      setMembers((await res.json()).members);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);
  useEffect(() => void load(), [load]);

  return (
    <div className="mx-auto max-w-7xl">
      <h1 className="text-xl font-bold tracking-tight text-[#1B2240]">My team</h1>
      <p className="mt-0.5 text-xs text-slate-500">Executives who report to you, with their pipeline summary.</p>

      <div className="mt-4 rounded-xl border border-slate-200 bg-white">
        {state === "loading" && (
          <div className="grid place-items-center py-16 text-slate-400">
            <Loader2 className="size-5 animate-spin" />
          </div>
        )}
        {state === "error" && (
          <div className="flex flex-col items-center gap-2 py-12 text-xs text-slate-500">
            <AlertCircle className="size-5 text-red-500" /> Could not load your team.
            <button onClick={load} className="cursor-pointer font-semibold text-[#FF6B00] hover:underline">Try again</button>
          </div>
        )}
        {state === "ready" && members.length === 0 && (
          <div className="py-14 text-center">
            <Users className="mx-auto size-6 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-[#1B2240]">No team members yet</p>
            <p className="mt-1 text-xs text-slate-500">The admin assigns executives to you from Sales Management.</p>
          </div>
        )}
        {state === "ready" && members.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2.5 font-semibold">Executive</th>
                  <th className="px-3 py-2.5 font-semibold">Territory</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Leads</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Open pipeline</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Won</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {members.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-2.5">
                      <span className="block font-medium text-slate-900">{m.fullName}</span>
                      <span className="block text-[11px] text-slate-500">{m.employeeCode} · {m.designation}</span>
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{m.territory ?? "—"}</td>
                    <td className="px-3 py-2.5 text-right">{m.leadCount}</td>
                    <td className="px-3 py-2.5 text-right">{inr(m.openPipeline)}</td>
                    <td className="px-3 py-2.5 text-right font-medium">{inr(m.wonValue)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${m.isActive ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                        {m.isActive ? "Active" : "Inactive"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
