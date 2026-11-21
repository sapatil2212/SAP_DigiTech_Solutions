import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Bar, BarChart, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  AlertCircle, ArrowLeft, ArrowRight, BellRing, CalendarCheck, Check, IndianRupee, LayoutGrid, List, Loader2, Mail, Pencil, Phone, Plus, Search,
  Target, Trash2, TrendingUp, Users, X,
} from "lucide-react";
import { toast } from "sonner";
import { Field, FormError, inputClass } from "./AuthShell";
import { LEAD_SOURCES, LEAD_STAGES, leadSchema, type Lead, type LeadInput, type LeadStage } from "@/lib/employeeSchemas";

const STAGE_COLOR: Record<LeadStage, string> = {
  New: "#64748B",
  Contacted: "#3B82F6",
  Qualified: "#8B5CF6",
  Proposal: "#F59E0B",
  Won: "#10B981",
  Lost: "#EF4444",
};
const OPEN_STAGES = LEAD_STAGES.filter((s) => s !== "Won" && s !== "Lost");

const inr = (n: number) =>
  n >= 10_000_000 ? `₹${(n / 10_000_000).toFixed(2)} Cr` : n >= 100_000 ? `₹${(n / 100_000).toFixed(2)} L` : `₹${Math.round(n).toLocaleString("en-IN")}`;
const todayIso = () => new Date().toISOString().slice(0, 10);

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) window.location.assign("/login");
  return { ok: res.ok, data };
}

const toInput = (l: Lead): LeadInput => ({
  name: l.name,
  company: l.company,
  phone: l.phone,
  email: l.email,
  source: l.source,
  stage: l.stage,
  value: l.value,
  nextFollowUp: l.nextFollowUp ?? "",
  notes: l.notes,
});

export function SalesDashboard({ firstName }: { firstName: string }) {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [view, setView] = useState<"board" | "table">("board");
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [editing, setEditing] = useState<Lead | "new" | null>(null);
  const [target, setTarget] = useState(500000);
  const [editingTarget, setEditingTarget] = useState(false);

  useEffect(() => {
    const t = Number(localStorage.getItem("sap_sales_target"));
    if (t > 0) setTarget(t);
  }, []);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const { ok, data } = await api("GET", "/api/employee/leads");
      if (!ok) throw new Error();
      setLeads(data.leads);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);
  useEffect(() => void load(), [load]);

  const upsert = (lead: Lead) => setLeads((cur) => (cur.some((l) => l.id === lead.id) ? cur.map((l) => (l.id === lead.id ? lead : l)) : [lead, ...cur]));

  const patch = async (lead: Lead, changes: Partial<LeadInput>, success?: string) => {
    const before = lead;
    upsert({ ...lead, ...changes, nextFollowUp: (changes.nextFollowUp ?? lead.nextFollowUp) || null } as Lead);
    const { ok, data } = await api("PUT", `/api/employee/leads/${lead.id}`, { ...toInput(lead), ...changes });
    if (ok) {
      upsert(data.lead);
      if (success) toast.success(success);
    } else {
      upsert(before);
      toast.error(data?.error || "Could not update lead");
    }
  };

  const remove = async (lead: Lead) => {
    if (!window.confirm(`Delete lead "${lead.name}"?`)) return;
    const { ok, data } = await api("DELETE", `/api/employee/leads/${lead.id}`);
    if (ok) {
      setLeads((cur) => cur.filter((l) => l.id !== lead.id));
      setEditing(null);
      toast.success("Lead deleted");
    } else toast.error(data?.error || "Could not delete lead");
  };

  const stats = useMemo(() => {
    const month = todayIso().slice(0, 7);
    const open = leads.filter((l) => OPEN_STAGES.includes(l.stage as never));
    const won = leads.filter((l) => l.stage === "Won");
    const wonMonth = won.filter((l) => l.updatedAt.slice(0, 7) === month);
    const closed = won.length + leads.filter((l) => l.stage === "Lost").length;
    return {
      open: open.length,
      pipeline: open.reduce((s, l) => s + l.value, 0),
      wonMonthValue: wonMonth.reduce((s, l) => s + l.value, 0),
      wonCount: won.length,
      conversion: closed ? Math.round((won.length / closed) * 100) : 0,
      byStage: LEAD_STAGES.map((s) => ({ stage: s, count: leads.filter((l) => l.stage === s).length })),
    };
  }, [leads]);

  const followUps = useMemo(() => {
    const today = todayIso();
    const week = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
    return leads
      .filter((l) => l.nextFollowUp && OPEN_STAGES.includes(l.stage as never) && l.nextFollowUp <= week)
      .sort((a, b) => a.nextFollowUp!.localeCompare(b.nextFollowUp!))
      .map((l) => ({ lead: l, overdue: l.nextFollowUp! < today, today: l.nextFollowUp === today }));
  }, [leads]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return leads.filter(
      (l) => (!source || l.source === source) && (!q || `${l.name} ${l.company} ${l.email} ${l.phone}`.toLowerCase().includes(q)),
    );
  }, [leads, query, source]);

  const progress = Math.min(100, Math.round((stats.wonMonthValue / target) * 100));

  const moveStage = (lead: Lead, dir: 1 | -1) => {
    const i = LEAD_STAGES.indexOf(lead.stage as LeadStage) + dir;
    if (i < 0 || i >= LEAD_STAGES.length) return;
    void patch(lead, { stage: LEAD_STAGES[i] }, `Moved to ${LEAD_STAGES[i]}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#1B2240]">Hi {firstName}, here's your sales day</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            {followUps.filter((f) => f.overdue || f.today).length
              ? `${followUps.filter((f) => f.overdue || f.today).length} follow-up(s) need attention today.`
              : "No follow-ups due today. Keep the pipeline moving."}
          </p>
        </div>
        <button onClick={() => setEditing("new")} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#FF6B00] px-4 text-[13px] font-semibold text-white shadow-md shadow-[#FF6B00]/20 transition hover:bg-[#E05300]">
          <Plus className="size-4" /> Add lead
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi icon={Users} label="Active leads" value={String(stats.open)} sub={`${leads.length} total`} />
        <Kpi icon={IndianRupee} label="Open pipeline" value={inr(stats.pipeline)} sub="Across open stages" />
        <Kpi icon={TrendingUp} label="Won this month" value={inr(stats.wonMonthValue)} sub={`${stats.wonCount} deals won overall`} />
        <Kpi icon={Target} label="Win rate" value={`${stats.conversion}%`} sub="Won of closed deals" />
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <div className="flex items-center justify-between">
            <h3 className="text-[13px] font-semibold text-[#1B2240]">Monthly target</h3>
            <button onClick={() => setEditingTarget((v) => !v)} className="cursor-pointer text-[11px] font-semibold text-[#FF6B00] hover:underline">
              {editingTarget ? "Done" : "Edit"}
            </button>
          </div>
          {editingTarget ? (
            <input
              type="number"
              min={0}
              value={target}
              onChange={(e) => {
                const v = Math.max(0, Number(e.target.value) || 0);
                setTarget(v);
                localStorage.setItem("sap_sales_target", String(v));
              }}
              className={`${inputClass()} mt-3`}
              aria-label="Monthly target in rupees"
            />
          ) : (
            <p className="mt-2 text-lg font-bold text-[#1B2240]">
              {inr(stats.wonMonthValue)} <span className="text-xs font-medium text-slate-400">of {inr(target)}</span>
            </p>
          )}
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
            <motion.div className="h-full rounded-full bg-[#FF6B00]" animate={{ width: `${target ? progress : 0}%` }} transition={{ duration: 0.5 }} />
          </div>
          <p className="mt-1.5 text-[11px] text-slate-500">{target ? `${progress}% achieved` : "Set a target to track progress"}</p>

          <h3 className="mt-5 text-[13px] font-semibold text-[#1B2240]">Pipeline by stage</h3>
          <div className="mt-2 h-40">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stats.byStage} margin={{ top: 4, right: 0, left: -28, bottom: 0 }}>
                <XAxis dataKey="stage" tick={{ fontSize: 10, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#64748B" }} axisLine={false} tickLine={false} />
                <Tooltip cursor={{ fill: "#F1F5F9" }} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="count" name="Leads" radius={[4, 4, 0, 0]}>
                  {stats.byStage.map((d) => (
                    <Cell key={d.stage} fill={STAGE_COLOR[d.stage]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="lg:col-span-2">
          <div className="flex items-center gap-2">
            <BellRing className="size-4 text-[#FF6B00]" />
            <h3 className="text-[13px] font-semibold text-[#1B2240]">Follow-ups (next 7 days)</h3>
          </div>
          {followUps.length === 0 ? (
            <p className="mt-6 text-center text-xs text-slate-400">Nothing scheduled. Add a follow-up date to a lead to see it here.</p>
          ) : (
            <ul className="mt-3 max-h-72 divide-y divide-slate-100 overflow-y-auto">
              {followUps.map(({ lead, overdue, today }) => (
                <li key={lead.id} className="flex items-center gap-3 py-2">
                  <span className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${overdue ? "bg-red-50 text-red-600" : today ? "bg-amber-50 text-amber-700" : "bg-slate-100 text-slate-600"}`}>
                    {overdue ? "Overdue" : today ? "Today" : lead.nextFollowUp}
                  </span>
                  <button onClick={() => setEditing(lead)} className="min-w-0 flex-1 cursor-pointer text-left">
                    <span className="block truncate text-[13px] font-medium text-slate-900">{lead.name}</span>
                    <span className="block truncate text-[11px] text-slate-500">
                      {lead.company || "No company"} · {lead.stage} · {inr(lead.value)}
                    </span>
                  </button>
                  {lead.phone && (
                    <a href={`tel:${lead.phone}`} aria-label={`Call ${lead.name}`} className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100">
                      <Phone className="size-3.5" />
                    </a>
                  )}
                  <button
                    onClick={() => patch(lead, { nextFollowUp: "" }, "Follow-up marked done")}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-emerald-50 hover:text-emerald-700"
                  >
                    <CalendarCheck className="size-3.5" /> Done
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[12rem] flex-1">
            <Search className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, company, phone…" className={`${inputClass()} pl-9`} aria-label="Search leads" />
          </div>
          <select value={source} onChange={(e) => setSource(e.target.value)} className={`${inputClass()} !w-auto`} aria-label="Filter by source">
            <option value="">All sources</option>
            {LEAD_SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
            {([["board", LayoutGrid], ["table", List]] as const).map(([k, Icon]) => (
              <button
                key={k}
                onClick={() => setView(k)}
                aria-label={`${k} view`}
                aria-pressed={view === k}
                className={`cursor-pointer rounded-md px-2.5 py-1.5 transition ${view === k ? "bg-[#1B2240] text-white" : "text-slate-500 hover:bg-slate-100"}`}
              >
                <Icon className="size-3.5" />
              </button>
            ))}
          </div>
        </div>

        {state === "loading" && (
          <div className="grid place-items-center py-16 text-slate-400">
            <Loader2 className="size-5 animate-spin" />
          </div>
        )}
        {state === "error" && (
          <div className="flex flex-col items-center gap-2 py-12 text-xs text-slate-500">
            <AlertCircle className="size-5 text-red-500" /> Could not load your leads.
            <button onClick={load} className="cursor-pointer font-semibold text-[#FF6B00] hover:underline">Try again</button>
          </div>
        )}
        {state === "ready" && leads.length === 0 && (
          <div className="py-14 text-center">
            <p className="text-sm font-semibold text-[#1B2240]">No leads yet</p>
            <p className="mt-1 text-xs text-slate-500">Add your first lead to start building your pipeline.</p>
            <button onClick={() => setEditing("new")} className="mt-4 inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#FF6B00] px-4 text-[13px] font-semibold text-white hover:bg-[#E05300]">
              <Plus className="size-4" /> Add lead
            </button>
          </div>
        )}

        {state === "ready" && leads.length > 0 && view === "board" && (
          <div className="mt-4 grid gap-3 overflow-x-auto pb-1 [grid-template-columns:repeat(6,minmax(11.5rem,1fr))]">
            {LEAD_STAGES.map((stage) => {
              const col = filtered.filter((l) => l.stage === stage);
              return (
                <div key={stage} className="rounded-xl bg-slate-50 p-2">
                  <div className="mb-2 flex items-center justify-between px-1">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                      <span className="size-2 rounded-full" style={{ background: STAGE_COLOR[stage] }} />
                      {stage}
                    </span>
                    <span className="text-[11px] text-slate-400">{col.length}</span>
                  </div>
                  <div className="space-y-2">
                    {col.map((l) => (
                      <div key={l.id} className="rounded-lg border border-slate-200 bg-white p-2.5">
                        <button onClick={() => setEditing(l)} className="block w-full cursor-pointer text-left">
                          <span className="block truncate text-[13px] font-semibold text-slate-900">{l.name}</span>
                          <span className="block truncate text-[11px] text-slate-500">{l.company || l.source}</span>
                          <span className="mt-1 block text-[12px] font-semibold text-[#1B2240]">{inr(l.value)}</span>
                        </button>
                        <div className="mt-2 flex items-center justify-between">
                          <button disabled={stage === LEAD_STAGES[0]} onClick={() => moveStage(l, -1)} aria-label="Move back" className="cursor-pointer rounded-md p-1 text-slate-400 transition hover:bg-slate-100 disabled:opacity-30">
                            <ArrowLeft className="size-3.5" />
                          </button>
                          {l.nextFollowUp && <span className="text-[10px] text-slate-400">{l.nextFollowUp}</span>}
                          <button disabled={stage === LEAD_STAGES[LEAD_STAGES.length - 1]} onClick={() => moveStage(l, 1)} aria-label="Move forward" className="cursor-pointer rounded-md p-1 text-slate-400 transition hover:bg-slate-100 disabled:opacity-30">
                            <ArrowRight className="size-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                    {col.length === 0 && <p className="py-4 text-center text-[11px] text-slate-300">Empty</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {state === "ready" && leads.length > 0 && view === "table" && (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[40rem] text-left text-[13px]">
              <thead>
                <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3 font-semibold">Lead</th>
                  <th className="py-2 pr-3 font-semibold">Stage</th>
                  <th className="py-2 pr-3 font-semibold">Source</th>
                  <th className="py-2 pr-3 text-right font-semibold">Value</th>
                  <th className="py-2 pr-3 font-semibold">Follow-up</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2 pr-3">
                      <button onClick={() => setEditing(l)} className="cursor-pointer text-left">
                        <span className="block font-medium text-slate-900">{l.name}</span>
                        <span className="block text-[11px] text-slate-500">{l.company}</span>
                      </button>
                    </td>
                    <td className="py-2 pr-3">
                      <select
                        value={l.stage}
                        onChange={(e) => patch(l, { stage: e.target.value as LeadStage }, `Moved to ${e.target.value}`)}
                        aria-label={`Stage for ${l.name}`}
                        className="cursor-pointer rounded-md border-0 px-2 py-1 text-[11px] font-bold text-white outline-none"
                        style={{ background: STAGE_COLOR[l.stage as LeadStage] }}
                      >
                        {LEAD_STAGES.map((s) => (
                          <option key={s} className="bg-white text-slate-900">{s}</option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2 pr-3 text-slate-600">{l.source}</td>
                    <td className="py-2 pr-3 text-right font-medium">{inr(l.value)}</td>
                    <td className="py-2 pr-3 text-slate-600">{l.nextFollowUp ?? "—"}</td>
                    <td>
                      <button onClick={() => setEditing(l)} aria-label={`Edit ${l.name}`} className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-slate-100">
                        <Pencil className="size-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No leads match your filters.</p>}
          </div>
        )}
      </Card>

      <AnimatePresence>
        {editing && (
          <LeadModal
            key={editing === "new" ? "new" : editing.id}
            lead={editing === "new" ? null : editing}
            onClose={() => setEditing(null)}
            onSaved={(l) => {
              upsert(l);
              setEditing(null);
            }}
            onDelete={editing === "new" ? undefined : () => remove(editing)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-xl border border-slate-200 bg-white p-4 ${className}`}>{children}</div>;
}

function Kpi({ icon: Icon, label, value, sub }: { icon: typeof Users; label: string; value: string; sub: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</span>
        <span className="grid size-7 place-items-center rounded-lg bg-[#FF6B00]/10 text-[#FF6B00]">
          <Icon className="size-3.5" />
        </span>
      </div>
      <p className="mt-2 text-xl font-bold text-[#1B2240]">{value}</p>
      <p className="text-[11px] text-slate-400">{sub}</p>
    </motion.div>
  );
}

function LeadModal({ lead, onClose, onSaved, onDelete }: { lead: Lead | null; onClose: () => void; onSaved: (l: Lead) => void; onDelete?: () => void }) {
  const [form, setForm] = useState<Record<string, string>>(() => {
    const i = lead ? toInput(lead) : { name: "", company: "", phone: "", email: "", source: "Website", stage: "New", value: 0, nextFollowUp: "", notes: "" };
    return Object.fromEntries(Object.entries(i).map(([k, v]) => [k, String(v ?? "")]));
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    setForm((f) => ({ ...f, [k]: e.target.value }));
    if (errors[k]) setErrors((x) => ({ ...x, [k]: "" }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = leadSchema.safeParse(form);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ||= i.message;
      setErrors(next);
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const { ok, data } = lead ? await api("PUT", `/api/employee/leads/${lead.id}`, parsed.data) : await api("POST", "/api/employee/leads", parsed.data);
      if (ok) {
        toast.success(lead ? "Lead updated" : "Lead added");
        onSaved(data.lead);
      } else setMessage(data?.error || "Could not save lead");
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  const input = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <Field id={`lead-${k}`} label={label} error={errors[k]}>
      <input id={`lead-${k}`} value={form[k]} onChange={set(k)} className={inputClass(!!errors[k])} {...props} />
    </Field>
  );

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-3 sm:items-center" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.form
        role="dialog"
        aria-modal="true"
        aria-label={lead ? "Edit lead" : "Add lead"}
        onSubmit={submit}
        noValidate
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 24, opacity: 0 }}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[#1B2240]">{lead ? "Edit lead" : "Add lead"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer rounded-md p-1.5 text-slate-400 hover:bg-slate-100">
            <X className="size-4" />
          </button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {input("name", "Contact name", { autoFocus: true })}
          {input("company", "Company")}
          {input("phone", "Phone", { type: "tel" })}
          {input("email", "Email", { type: "email" })}
          <Field id="lead-source" label="Source">
            <select id="lead-source" value={form.source} onChange={set("source")} className={inputClass()}>
              {LEAD_SOURCES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field id="lead-stage" label="Stage">
            <select id="lead-stage" value={form.stage} onChange={set("stage")} className={inputClass()}>
              {LEAD_STAGES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          {input("value", "Deal value (₹)", { type: "number", min: 0 })}
          {input("nextFollowUp", "Next follow-up", { type: "date" })}
          <div className="sm:col-span-2">
            <Field id="lead-notes" label="Notes" error={errors.notes}>
              <textarea id="lead-notes" rows={2} value={form.notes} onChange={set("notes")} className={`${inputClass(!!errors.notes)} h-auto py-2`} />
            </Field>
          </div>
        </div>
        <div className="mt-3"><FormError message={message} /></div>
        <div className="mt-5 flex items-center justify-between gap-2">
          {onDelete ? (
            <button type="button" onClick={onDelete} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-red-600 transition hover:bg-red-50">
              <Trash2 className="size-3.5" /> Delete
            </button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <button type="button" onClick={onClose} className="cursor-pointer rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg bg-[#FF6B00] px-5 text-[13px] font-semibold text-white transition hover:bg-[#E05300] disabled:opacity-60">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Check className="size-3.5" />}
              {busy ? "Saving…" : "Save lead"}
            </button>
          </div>
        </div>
        {lead?.email && (
          <a href={`mailto:${lead.email}`} className="mt-3 inline-flex items-center gap-1.5 text-[11px] text-slate-500 hover:text-[#FF6B00]">
            <Mail className="size-3" /> {lead.email}
          </a>
        )}
      </motion.form>
    </motion.div>
  );
}
