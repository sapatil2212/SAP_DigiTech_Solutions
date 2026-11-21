import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertCircle, Copy, KeyRound, Loader2, Pencil, Plus, Search, Trash2, UserCheck, UserX, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { SalesEmployeeRow } from "@/lib/salesSchemas";

const inr = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Sales Management section of the super-admin dashboard. Modules are added here as phases ship. */
export function SalesAdmin() {
  return (
    <Tabs defaultValue="overview" className="space-y-4">
      <TabsList className="h-auto flex-wrap justify-start">
        <TabsTrigger value="overview">Sales Overview</TabsTrigger>
        <TabsTrigger value="executives">Sales Executives</TabsTrigger>
      </TabsList>
      <TabsContent value="overview"><Overview /></TabsContent>
      <TabsContent value="executives"><Executives /></TabsContent>
    </Tabs>
  );
}

interface OverviewData {
  totalExecutives: number;
  activeExecutives: number;
  activeManagers: number;
  totalLeads: number;
  openPipeline: number;
  wonValue: number;
  wonDeals: number;
  lostDeals: number;
  topPerformers: Array<{ employeeId: string; name: string; revenue: number; deals: number }>;
}

function Overview() {
  const [data, setData] = useState<OverviewData | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api("GET", "/api/admin/sales/overview").then((r) => (r.ok ? setData(r.data) : setError(true)));
  }, []);

  if (error) return <ErrorBox text="Could not load the sales overview." />;
  if (!data) return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>;

  const cards: Array<[string, string, string]> = [
    ["Sales executives", String(data.totalExecutives), `${data.activeExecutives} active, ${data.activeManagers} managers`],
    ["Total leads", String(data.totalLeads), "All executives"],
    ["Open pipeline", inr(data.openPipeline), "Leads not yet won or lost"],
    ["Revenue won", inr(data.wonValue), `${data.wonDeals} won, ${data.lostDeals} lost`],
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map(([label, value, sub]) => (
          <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</p>
            <p className="mt-1.5 text-2xl font-bold text-slate-900">{value}</p>
            <p className="text-xs text-slate-400">{sub}</p>
          </div>
        ))}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <h3 className="text-sm font-semibold text-slate-900">Top performing executives</h3>
        {data.topPerformers.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-400">No won deals yet.</p>
        ) : (
          <ol className="mt-2 divide-y divide-slate-100">
            {data.topPerformers.map((p, i) => (
              <li key={p.employeeId} className="flex items-center gap-3 py-2 text-sm">
                <span className="grid size-6 place-items-center rounded-full bg-slate-100 text-[11px] font-bold text-slate-600">{i + 1}</span>
                <span className="flex-1 font-medium text-slate-900">{p.name}</span>
                <span className="text-xs text-slate-500">{p.deals} deals</span>
                <span className="font-semibold text-slate-900">{inr(p.revenue)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
      <p className="text-xs text-slate-400">Attendance, field visits, quotations and targets will appear here as those modules are released.</p>
    </div>
  );
}

function ErrorBox({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200 bg-white py-10 text-sm text-slate-500">
      <AlertCircle className="size-5 text-red-500" /> {text}
      {onRetry && <Button variant="outline" size="sm" onClick={onRetry}>Try again</Button>}
    </div>
  );
}

function Executives() {
  const [rows, setRows] = useState<SalesEmployeeRow[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [form, setForm] = useState<SalesEmployeeRow | "new" | null>(null);
  const [detail, setDetail] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SalesEmployeeRow | null>(null);
  const [secret, setSecret] = useState<{ title: string; password: string } | null>(null);
  const [managers, setManagers] = useState<SalesEmployeeRow[]>([]);
  const pageSize = 15;

  const load = useCallback(async () => {
    setState("loading");
    const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), ...(q && { q }), ...(role && { role }), ...(status && { status }) });
    const r = await api("GET", `/api/admin/sales/employees?${qs}`);
    if (!r.ok) return setState("error");
    setRows(r.data.employees);
    setTotal(r.data.total);
    setState("ready");
  }, [page, q, role, status]);

  useEffect(() => {
    const t = setTimeout(load, q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  useEffect(() => {
    api("GET", "/api/admin/sales/employees?role=manager&status=active&pageSize=100").then((r) => r.ok && setManagers(r.data.employees));
  }, [rows.length]);

  const toggleActive = async (e: SalesEmployeeRow) => {
    const r = await api("PATCH", `/api/admin/sales/employees/${e.id}`, { isActive: !e.isActive });
    if (r.ok) {
      toast.success(e.isActive ? "Account deactivated" : "Account reactivated");
      load();
    } else toast.error(r.data?.error || "Update failed");
  };
  const resetPassword = async (e: SalesEmployeeRow) => {
    const r = await api("POST", `/api/admin/sales/employees/${e.id}/reset-password`);
    if (r.ok) setSecret({ title: `New password for ${e.fullName}`, password: r.data.temporaryPassword });
    else toast.error(r.data?.error || "Reset failed");
  };
  const remove = async (e: SalesEmployeeRow) => {
    const r = await api("DELETE", `/api/admin/sales/employees/${e.id}`);
    setConfirmDelete(null);
    if (r.ok) {
      toast.success("Employee deleted");
      load();
    } else toast.error(r.data?.error || "Delete failed");
  };

  const pages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[14rem] flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" />
          <Input value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search name, email, ID, territory" className="pl-9" aria-label="Search executives" />
        </div>
        <select value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm" aria-label="Role filter">
          <option value="">All roles</option>
          <option value="executive">Executives</option>
          <option value="manager">Managers</option>
        </select>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className="h-9 rounded-md border border-slate-200 bg-white px-2 text-sm" aria-label="Status filter">
          <option value="">Any status</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
        </select>
        <Button onClick={() => setForm("new")}><Plus className="size-4" /> Add employee</Button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white">
        {state === "error" ? (
          <ErrorBox text="Could not load employees." onRetry={load} />
        ) : state === "loading" && rows.length === 0 ? (
          <div className="space-y-2 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : rows.length === 0 ? (
          <div className="py-14 text-center">
            <Users className="mx-auto size-6 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-900">No sales employees found</p>
            <p className="mt-1 text-xs text-slate-500">Add an employee, or change the filters.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Manager / Territory</TableHead>
                  <TableHead className="text-right">Leads</TableHead>
                  <TableHead className="text-right">Won</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((e) => (
                  <TableRow key={e.id} className={state === "loading" ? "opacity-60" : undefined}>
                    <TableCell>
                      <button onClick={() => setDetail(e.id)} className="cursor-pointer text-left">
                        <span className="block font-medium text-slate-900 hover:underline">{e.fullName}</span>
                        <span className="block text-xs text-slate-500">{e.employeeCode} · {e.email}</span>
                      </button>
                    </TableCell>
                    <TableCell><Badge variant="secondary">{e.role === "manager" ? "Manager" : "Executive"}</Badge></TableCell>
                    <TableCell className="text-xs text-slate-600">{e.managerName ?? "No manager"}<br />{e.territory ?? "No territory"}</TableCell>
                    <TableCell className="text-right">{e.leadCount}</TableCell>
                    <TableCell className="text-right font-medium">{inr(e.wonValue)}</TableCell>
                    <TableCell>
                      <Badge variant={e.isActive ? "default" : "outline"}>{e.isActive ? "Active" : "Inactive"}</Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" aria-label={`Edit ${e.fullName}`} onClick={() => setForm(e)}><Pencil className="size-4" /></Button>
                        <Button variant="ghost" size="icon" aria-label={`Reset password for ${e.fullName}`} onClick={() => resetPassword(e)}><KeyRound className="size-4" /></Button>
                        <Button variant="ghost" size="icon" aria-label={e.isActive ? `Deactivate ${e.fullName}` : `Reactivate ${e.fullName}`} onClick={() => toggleActive(e)}>
                          {e.isActive ? <UserX className="size-4" /> : <UserCheck className="size-4" />}
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Delete ${e.fullName}`} onClick={() => setConfirmDelete(e)}><Trash2 className="size-4 text-red-500" /></Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {total > pageSize && (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
            <span>{total} employees</span>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span>Page {page} of {pages}</span>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </div>

      {form && (
        <EmployeeForm
          key={form === "new" ? "new" : form.id}
          employee={form === "new" ? null : form}
          managers={managers.filter((m) => form === "new" || m.id !== form.id)}
          onClose={() => setForm(null)}
          onSaved={(password) => {
            setForm(null);
            load();
            if (password) setSecret({ title: "Employee created. Share these sign-in details securely", password });
          }}
        />
      )}
      {detail && <EmployeeDetail id={detail} onClose={() => setDetail(null)} />}

      <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {confirmDelete?.fullName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the account. Employees who own leads or manage a team cannot be deleted; deactivate them instead to keep their records.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => confirmDelete && remove(confirmDelete)}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!secret} onOpenChange={(o) => !o && setSecret(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{secret?.title}</DialogTitle>
            <DialogDescription>This temporary password is shown once. The employee can change it from My profile after signing in.</DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm">
            <span className="break-all">{secret?.password}</span>
            <Button variant="outline" size="sm" onClick={() => { void navigator.clipboard.writeText(secret?.password ?? ""); toast.success("Copied"); }}>
              <Copy className="size-4" /> Copy
            </Button>
          </div>
          <DialogFooter><Button onClick={() => setSecret(null)}>Done</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function EmployeeForm({ employee, managers, onClose, onSaved }: { employee: SalesEmployeeRow | null; managers: SalesEmployeeRow[]; onClose: () => void; onSaved: (tempPassword?: string) => void }) {
  const [v, setV] = useState({
    fullName: employee?.fullName ?? "",
    email: employee?.email ?? "",
    phone: employee?.phone ?? "",
    department: employee?.department ?? "Sales",
    designation: employee?.designation ?? "Sales Executive",
    role: employee?.role === "manager" ? "manager" : "executive",
    managerId: employee?.managerId ?? "",
    territory: employee?.territory ?? "",
    joiningDate: employee?.joiningDate ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV((s) => ({ ...s, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    const payload = { ...v, managerId: v.role === "manager" ? null : v.managerId || null, territory: v.territory || null, joiningDate: v.joiningDate || null };
    const { email, ...updatable } = payload;
    const r = employee
      ? await api("PATCH", `/api/admin/sales/employees/${employee.id}`, updatable)
      : await api("POST", "/api/admin/sales/employees", { ...payload, territory: v.territory, joiningDate: v.joiningDate });
    setBusy(false);
    if (r.ok) {
      toast.success(employee ? "Employee updated" : "Employee created");
      onSaved(r.data.temporaryPassword);
    } else setMessage(r.data?.error || "Could not save");
  };

  const field = (k: keyof typeof v, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-xs font-medium text-slate-700">
      {label}
      <Input className="mt-1" value={v[k]} onChange={set(k)} {...props} />
    </label>
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{employee ? "Edit employee" : "Add sales employee"}</DialogTitle>
          <DialogDescription>{employee ? employee.employeeCode : "A temporary password is generated after saving."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          {field("fullName", "Full name", { required: true })}
          {field("email", "Work email", { type: "email", required: true, disabled: !!employee })}
          {field("phone", "Mobile", { type: "tel", required: true })}
          {field("designation", "Job title", { required: true })}
          {field("department", "Department", { required: true })}
          {field("territory", "Sales territory")}
          <label className="block text-xs font-medium text-slate-700">
            Role
            <select value={v.role} onChange={set("role")} className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm">
              <option value="executive">Sales Executive</option>
              <option value="manager">Sales Manager</option>
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Reporting manager
            <select value={v.managerId} onChange={set("managerId")} disabled={v.role === "manager"} className="mt-1 h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-sm disabled:opacity-50">
              <option value="">No manager</option>
              {managers.map((m) => <option key={m.id} value={m.id}>{m.fullName}</option>)}
            </select>
          </label>
          {field("joiningDate", "Joining date", { type: "date" })}
          {message && <p role="alert" className="text-xs font-medium text-red-600 sm:col-span-2">{message}</p>}
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="size-4 animate-spin" />} Save</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

interface Detail {
  employee: SalesEmployeeRow;
  onboardingStatus: string;
  byStage: Array<{ stage: string; count: number; value: number }>;
  team: Array<{ id: string; fullName: string; isActive: boolean }>;
  audit: Array<{ id: string; action: string; actor: string; createdAt: string }>;
}

function EmployeeDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api("GET", `/api/admin/sales/employees/${id}`).then((r) => (r.ok ? setD(r.data) : setError(true)));
  }, [id]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{d?.employee.fullName ?? "Employee"}</DialogTitle>
          <DialogDescription>{d ? `${d.employee.employeeCode} · ${d.employee.designation}` : "Loading…"}</DialogDescription>
        </DialogHeader>
        {error && <ErrorBox text="Could not load this employee." />}
        {!d && !error && <Skeleton className="h-40" />}
        {d && (
          <div className="space-y-4 text-sm">
            <dl className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
              {([
                ["Email", d.employee.email],
                ["Mobile", d.employee.phone],
                ["Role", d.employee.role],
                ["Manager", d.employee.managerName ?? "None"],
                ["Territory", d.employee.territory ?? "None"],
                ["Joined", d.employee.joiningDate ?? "—"],
                ["Onboarding", d.onboardingStatus.replace("_", " ")],
                ["Last sign-in", d.employee.lastLoginAt ? new Date(d.employee.lastLoginAt).toLocaleString("en-IN") : "Never"],
              ] as const).map(([k, val]) => (
                <div key={k} className="flex gap-2"><dt className="w-24 shrink-0 text-slate-500">{k}</dt><dd className="break-words">{val}</dd></div>
              ))}
            </dl>
            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Pipeline</h4>
              {d.byStage.length === 0 ? <p className="text-xs text-slate-400">No leads yet.</p> : (
                <div className="flex flex-wrap gap-2">
                  {d.byStage.map((s) => <Badge key={s.stage} variant="secondary">{s.stage}: {s.count} · {inr(s.value)}</Badge>)}
                </div>
              )}
            </section>
            {d.team.length > 0 && (
              <section>
                <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Team</h4>
                <p className="text-xs text-slate-600">{d.team.map((t) => t.fullName + (t.isActive ? "" : " (inactive)")).join(", ")}</p>
              </section>
            )}
            <section>
              <h4 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Activity log</h4>
              {d.audit.length === 0 ? <p className="text-xs text-slate-400">No recorded changes.</p> : (
                <ul className="divide-y divide-slate-100 text-xs">
                  {d.audit.map((a) => (
                    <li key={a.id} className="flex justify-between gap-3 py-1.5">
                      <span><strong>{a.action}</strong> by {a.actor}</span>
                      <span className="shrink-0 text-slate-400">{new Date(a.createdAt).toLocaleString("en-IN")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
