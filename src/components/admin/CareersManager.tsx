import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  Briefcase, Download, Loader2, Lock, Pencil, Plus, RefreshCw, Sparkles, Trash2, Upload, Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  APPLICATION_STATUSES, JOB_TYPES, MAX_FILE_BYTES, WORK_MODES, jobDraftSchema, jobPublishSchema,
  type ApplicationStatus,
} from "@/lib/careersSchemas";

const TOKEN_KEY = "sap_careers_admin_token";

interface AdminJob {
  id: string;
  title: string;
  department: string;
  location: string;
  jobType: string;
  workMode: string;
  experience: string;
  salaryRange?: string;
  summary: string;
  description: string;
  responsibilities: string[];
  requirements: string[];
  skills: string[];
  benefits: string[];
  openings: number;
  deadline?: string;
  status: "draft" | "published";
  updatedAt: string;
  applicantCount: number;
}

interface AdminApplication {
  id: string;
  jobId: string;
  jobTitle: string;
  jobDeleted: boolean;
  fullName: string;
  email: string;
  phone: string;
  currentLocation: string;
  totalExperience: string;
  currentCompanyRole: string;
  noticePeriod: string;
  expectedCtc: string;
  currentCtc?: string;
  linkedin?: string;
  coverNote?: string;
  cv: { originalName: string; size: number };
  status: ApplicationStatus;
  createdAt: string;
}

class AuthError extends Error {}
class ApiError extends Error {
  constructor(message: string, public status: number, public fields?: Record<string, string>) {
    super(message);
  }
}

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");

// ───────────── form state ─────────────

interface JobFormState {
  title: string; department: string; location: string; jobType: string; workMode: string;
  experience: string; salaryRange: string; summary: string; description: string;
  responsibilities: string; requirements: string; skills: string; benefits: string;
  openings: string; deadline: string;
}

const emptyForm: JobFormState = {
  title: "", department: "", location: "", jobType: "", workMode: "", experience: "", salaryRange: "",
  summary: "", description: "", responsibilities: "", requirements: "", skills: "", benefits: "",
  openings: "1", deadline: "",
};

const toLines = (v: string) => v.split("\n").map((s) => s.trim()).filter(Boolean);

function formFromJob(j: AdminJob | Record<string, any>): JobFormState {
  const lines = (v: unknown) => (Array.isArray(v) ? v.join("\n") : "");
  return {
    title: j.title ?? "", department: j.department ?? "", location: j.location ?? "",
    jobType: j.jobType ?? "", workMode: j.workMode ?? "", experience: j.experience ?? "",
    salaryRange: j.salaryRange ?? "", summary: j.summary ?? "", description: j.description ?? "",
    responsibilities: lines(j.responsibilities), requirements: lines(j.requirements),
    skills: lines(j.skills), benefits: lines(j.benefits),
    openings: String(j.openings ?? 1), deadline: j.deadline ?? "",
  };
}

function payloadFromForm(f: JobFormState) {
  return {
    title: f.title, department: f.department, location: f.location, jobType: f.jobType,
    workMode: f.workMode, experience: f.experience, salaryRange: f.salaryRange,
    summary: f.summary, description: f.description,
    responsibilities: toLines(f.responsibilities), requirements: toLines(f.requirements),
    skills: toLines(f.skills), benefits: toLines(f.benefits),
    openings: f.openings === "" ? 1 : Number(f.openings), deadline: f.deadline,
  };
}

// ───────────── component ─────────────

export function CareersManager() {
  const [token, setToken] = useState<string | null>(() =>
    typeof window === "undefined" ? null : window.sessionStorage.getItem(TOKEN_KEY),
  );

  const logout = useCallback(() => {
    window.sessionStorage.removeItem(TOKEN_KEY);
    setToken(null);
  }, []);

  const adminFetch = useCallback(
    async (path: string, init: RequestInit = {}): Promise<Response> => {
      const headers = new Headers(init.headers);
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const res = await fetch(`/api/careers/admin${path}`, { ...init, headers });
      if (res.status === 401) {
        logout();
        toast.error("Session expired. Please sign in again.");
        throw new AuthError("Unauthorized");
      }
      return res;
    },
    [token, logout],
  );

  const adminJson = useCallback(
    async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
      const res = await adminFetch(path, init);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(data?.error || `Request failed (${res.status})`, res.status, data?.fields);
      return data as T;
    },
    [adminFetch],
  );

  if (!token) {
    return <LoginForm onLogin={(t) => { window.sessionStorage.setItem(TOKEN_KEY, t); setToken(t); }} />;
  }
  return <CareersPanel adminFetch={adminFetch} adminJson={adminJson} onLogout={logout} />;
}

function LoginForm({ onLogin }: { onLogin: (token: string) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/careers/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.token) {
        onLogin(data.token);
        return;
      }
      if (res.status === 503) setMessage("Set ADMIN_PASSWORD in the server environment and restart the server");
      else setMessage(data?.error || "Sign in failed");
      if (res.status !== 503) toast.error(data?.error || "Sign in failed");
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="max-w-md mx-auto rounded-2xl bg-white border border-slate-200/80 p-6 shadow-sm space-y-4">
      <div className="flex items-center gap-2 text-slate-900 font-bold"><Lock className="size-4" /> Careers admin sign in</div>
      <p className="text-xs text-slate-500">Enter the admin password to manage job listings and applicants.</p>
      <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Admin password" />
      {message && <p role="alert" className="text-xs font-medium text-red-600">{message}</p>}
      <Button type="submit" disabled={busy || !password} className="w-full">
        {busy && <Loader2 className="size-4 animate-spin" />} Sign in
      </Button>
    </form>
  );
}

type AdminFetch = (path: string, init?: RequestInit) => Promise<Response>;
type AdminJson = <T>(path: string, init?: RequestInit) => Promise<T>;

function CareersPanel({ adminFetch, adminJson, onLogout }: { adminFetch: AdminFetch; adminJson: AdminJson; onLogout: () => void }) {
  const [jobs, setJobs] = useState<AdminJob[]>([]);
  const [jobsState, setJobsState] = useState<"loading" | "ready" | "error">("loading");
  const [filterJob, setFilterJob] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [apps, setApps] = useState<AdminApplication[]>([]);
  const [appsState, setAppsState] = useState<"loading" | "ready" | "error">("loading");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminJob | null>(null);
  const [toDelete, setToDelete] = useState<AdminJob | null>(null);
  const [detail, setDetail] = useState<AdminApplication | null>(null);

  const loadJobs = useCallback(async () => {
    setJobsState("loading");
    try {
      const data = await adminJson<{ jobs: AdminJob[] }>("/jobs");
      setJobs(data.jobs);
      setJobsState("ready");
    } catch (e) {
      if (!(e instanceof AuthError)) setJobsState("error");
    }
  }, [adminJson]);

  const loadApps = useCallback(async () => {
    setAppsState("loading");
    try {
      const qs = new URLSearchParams();
      if (filterJob !== "all") qs.set("jobId", filterJob);
      if (filterStatus !== "all") qs.set("status", filterStatus);
      const data = await adminJson<{ applications: AdminApplication[] }>(`/applications?${qs}`);
      setApps(data.applications);
      setAppsState("ready");
    } catch (e) {
      if (!(e instanceof AuthError)) setAppsState("error");
    }
  }, [adminJson, filterJob, filterStatus]);

  useEffect(() => { void loadJobs(); }, [loadJobs]);
  useEffect(() => { void loadApps(); }, [loadApps]);

  const refreshAll = () => { void loadJobs(); void loadApps(); };

  const togglePublish = async (job: AdminJob) => {
    const publish = job.status !== "published";
    try {
      await adminJson(`/jobs/${job.id}/publish`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ published: publish }),
      });
      toast.success(publish ? "Job published" : "Job unpublished");
      void loadJobs();
    } catch (e) {
      if (e instanceof ApiError && e.fields) {
        toast.error(`Cannot publish: ${Object.values(e.fields).join("; ")}. Edit the job to complete it.`);
      } else if (!(e instanceof AuthError)) {
        toast.error(e instanceof Error ? e.message : "Failed to update job");
      }
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;
    try {
      await adminJson(`/jobs/${toDelete.id}`, { method: "DELETE" });
      toast.success("Job deleted");
      setToDelete(null);
      void loadJobs();
      void loadApps();
    } catch (e) {
      if (!(e instanceof AuthError)) toast.error(e instanceof Error ? e.message : "Failed to delete job");
    }
  };

  const changeStatus = async (app: AdminApplication, status: ApplicationStatus) => {
    const prev = apps;
    setApps((list) => list.map((a) => (a.id === app.id ? { ...a, status } : a)));
    setDetail((d) => (d && d.id === app.id ? { ...d, status } : d));
    try {
      await adminJson(`/applications/${app.id}`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }),
      });
    } catch (e) {
      setApps(prev);
      setDetail((d) => (d && d.id === app.id ? { ...d, status: app.status } : d));
      if (!(e instanceof AuthError)) toast.error(e instanceof Error ? e.message : "Failed to update status");
    }
  };

  const downloadCv = async (app: AdminApplication) => {
    try {
      const res = await adminFetch(`/applications/${app.id}/cv`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.error || "CV download failed");
      }
      const blob = await res.blob();
      const href = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = href;
      a.download = app.cv.originalName || "cv";
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(href);
    } catch (e) {
      if (!(e instanceof AuthError)) toast.error(e instanceof Error ? e.message : "CV download failed");
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end gap-2">
        <Button variant="outline" size="sm" onClick={refreshAll}><RefreshCw className="size-3.5" /> Refresh</Button>
        <Button variant="outline" size="sm" onClick={onLogout}>Sign out</Button>
      </div>

      <Tabs defaultValue="jobs">
        <TabsList>
          <TabsTrigger value="jobs"><Briefcase className="size-3.5 mr-1.5" /> Job Listings</TabsTrigger>
          <TabsTrigger value="applicants"><Users className="size-3.5 mr-1.5" /> Applicants</TabsTrigger>
        </TabsList>

        <TabsContent value="jobs" className="space-y-4">
          <div className="flex justify-end">
            <Button onClick={() => { setEditing(null); setFormOpen(true); }}><Plus className="size-4" /> Publish New Job</Button>
          </div>
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Title</TableHead><TableHead>Department</TableHead><TableHead>Location</TableHead>
                  <TableHead>Status</TableHead><TableHead>Applicants</TableHead><TableHead>Updated</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {jobsState === "loading" && [0, 1, 2].map((i) => (
                  <TableRow key={i}><TableCell colSpan={7}><Skeleton className="h-6 w-full" /></TableCell></TableRow>
                ))}
                {jobsState === "error" && (
                  <TableRow><TableCell colSpan={7} className="text-center text-sm text-red-600">
                    Failed to load jobs. <button className="underline" onClick={() => void loadJobs()}>Retry</button>
                  </TableCell></TableRow>
                )}
                {jobsState === "ready" && jobs.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="text-center text-sm text-slate-500">No jobs yet. Click "Publish New Job" to create one.</TableCell></TableRow>
                )}
                {jobsState === "ready" && jobs.map((job) => (
                  <TableRow key={job.id}>
                    <TableCell className="font-semibold">{job.title}</TableCell>
                    <TableCell>{job.department || "—"}</TableCell>
                    <TableCell>{job.location || "—"}</TableCell>
                    <TableCell>
                      <Badge variant={job.status === "published" ? "default" : "secondary"}>{job.status === "published" ? "Published" : "Draft"}</Badge>
                    </TableCell>
                    <TableCell>{job.applicantCount}</TableCell>
                    <TableCell>{fmtDate(job.updatedAt)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap space-x-1">
                      <Button size="sm" variant="outline" onClick={() => void togglePublish(job)}>
                        {job.status === "published" ? "Unpublish" : "Publish"}
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Edit ${job.title}`} onClick={() => { setEditing(job); setFormOpen(true); }}><Pencil className="size-4" /></Button>
                      <Button size="icon" variant="ghost" aria-label={`Delete ${job.title}`} onClick={() => setToDelete(job)}><Trash2 className="size-4 text-red-600" /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>

        <TabsContent value="applicants" className="space-y-4">
          <div className="flex flex-wrap gap-3">
            <Select value={filterJob} onValueChange={setFilterJob}>
              <SelectTrigger className="w-64"><SelectValue placeholder="All jobs" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All jobs</SelectItem>
                {jobs.map((j) => <SelectItem key={j.id} value={j.id}>{j.title}</SelectItem>)}
                <SelectItem value="deleted">(deleted job)</SelectItem>
              </SelectContent>
            </Select>
            <Select value={filterStatus} onValueChange={setFilterStatus}>
              <SelectTrigger className="w-44"><SelectValue placeholder="All statuses" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All statuses</SelectItem>
                {APPLICATION_STATUSES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="rounded-2xl bg-white border border-slate-200/80 shadow-xs overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Applicant</TableHead><TableHead>Job</TableHead><TableHead>Contact</TableHead>
                  <TableHead>Location</TableHead><TableHead>Experience</TableHead><TableHead>Company / Role</TableHead>
                  <TableHead>Notice</TableHead><TableHead>CTC (cur / exp)</TableHead>
                  <TableHead>Status</TableHead><TableHead>Submitted</TableHead><TableHead className="text-right">CV</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {appsState === "loading" && [0, 1, 2].map((i) => (
                  <TableRow key={i}><TableCell colSpan={11}><Skeleton className="h-6 w-full" /></TableCell></TableRow>
                ))}
                {appsState === "error" && (
                  <TableRow><TableCell colSpan={11} className="text-center text-sm text-red-600">
                    Failed to load applicants. <button className="underline" onClick={() => void loadApps()}>Retry</button>
                  </TableCell></TableRow>
                )}
                {appsState === "ready" && apps.length === 0 && (
                  <TableRow><TableCell colSpan={11} className="text-center text-sm text-slate-500">No applications found.</TableCell></TableRow>
                )}
                {appsState === "ready" && apps.map((a) => (
                  <TableRow key={a.id} className="cursor-pointer" onClick={() => setDetail(a)}>
                    <TableCell className="font-semibold">{a.fullName}</TableCell>
                    <TableCell>{a.jobTitle}{a.jobDeleted && <span className="text-slate-400"> (deleted job)</span>}</TableCell>
                    <TableCell><div>{a.email}</div><div className="text-slate-500">{a.phone}</div></TableCell>
                    <TableCell>{a.currentLocation}</TableCell>
                    <TableCell>{a.totalExperience}</TableCell>
                    <TableCell>{a.currentCompanyRole}</TableCell>
                    <TableCell>{a.noticePeriod}</TableCell>
                    <TableCell>{a.currentCtc || "—"} / {a.expectedCtc}</TableCell>
                    <TableCell onClick={(e) => e.stopPropagation()}>
                      <StatusSelect value={a.status} onChange={(s) => void changeStatus(a, s)} />
                    </TableCell>
                    <TableCell>{fmtDate(a.createdAt)}</TableCell>
                    <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                      <Button size="sm" variant="outline" onClick={() => void downloadCv(a)}><Download className="size-3.5" /> CV</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </TabsContent>
      </Tabs>

      {formOpen && (
        <JobFormDialog
          job={editing}
          adminJson={adminJson}
          onClose={() => setFormOpen(false)}
          onSaved={() => { setFormOpen(false); void loadJobs(); }}
        />
      )}

      <AlertDialog open={!!toDelete} onOpenChange={(o) => !o && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this job?</AlertDialogTitle>
            <AlertDialogDescription>
              "{toDelete?.title}" will be removed from the careers page. Existing applications are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={!!detail} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle>{detail.fullName}</DialogTitle>
                <DialogDescription>Applied for {detail.jobTitle} on {fmtDate(detail.createdAt)}</DialogDescription>
              </DialogHeader>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                {([
                  ["Email", detail.email], ["Phone", detail.phone], ["Current location", detail.currentLocation],
                  ["Total experience", detail.totalExperience], ["Current company / role", detail.currentCompanyRole],
                  ["Notice period", detail.noticePeriod], ["Current CTC", detail.currentCtc || "—"], ["Expected CTC", detail.expectedCtc],
                ] as const).map(([k, v]) => (
                  <div key={k}><dt className="text-xs text-slate-500">{k}</dt><dd className="font-medium break-words">{v}</dd></div>
                ))}
                <div>
                  <dt className="text-xs text-slate-500">LinkedIn / portfolio</dt>
                  <dd className="font-medium break-all">
                    {detail.linkedin && /^https?:\/\//i.test(detail.linkedin)
                      ? <a href={detail.linkedin} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">{detail.linkedin}</a>
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Status</dt>
                  <dd><StatusSelect value={detail.status} onChange={(s) => void changeStatus(detail, s)} /></dd>
                </div>
              </dl>
              {detail.coverNote && (
                <div>
                  <div className="text-xs text-slate-500 mb-1">Cover note</div>
                  <p className="text-sm whitespace-pre-line">{detail.coverNote}</p>
                </div>
              )}
              <DialogFooter>
                <Button onClick={() => void downloadCv(detail)}><Download className="size-4" /> Download CV</Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function StatusSelect({ value, onChange }: { value: ApplicationStatus; onChange: (s: ApplicationStatus) => void }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as ApplicationStatus)}>
      <SelectTrigger className="h-8 w-36 capitalize"><SelectValue /></SelectTrigger>
      <SelectContent>
        {APPLICATION_STATUSES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

// ───────────── job form ─────────────

function Field({ label, error, children, className = "" }: { label: string; error?: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <label className="block text-xs font-bold text-slate-700 mb-1">{label}</label>
      {children}
      {error && <p className="text-xs text-red-600 mt-1">{error}</p>}
    </div>
  );
}

function JobFormDialog({ job, adminJson, onClose, onSaved }: {
  job: AdminJob | null; adminJson: AdminJson; onClose: () => void; onSaved: () => void;
}) {
  const [form, setForm] = useState<JobFormState>(() => (job ? formFromJob(job) : emptyForm));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const isPublished = job?.status === "published";

  const set = (key: keyof JobFormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const handleJd = async (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (![".pdf", ".docx", ".txt"].some((x) => lower.endsWith(x))) return void toast.error("Upload a PDF, DOCX or TXT file");
    if (file.size > MAX_FILE_BYTES) return void toast.error("File must be 5 MB or smaller");
    setAnalyzing(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const data = await adminJson<{ fields: Record<string, any> }>("/analyze-jd", { method: "POST", body: fd });
      setForm((f) => ({ ...f, ...formFromJob(data.fields) }));
      toast.success("Fields pre-filled. Review before publishing");
    } catch (e) {
      if (!(e instanceof AuthError)) toast.error(e instanceof Error ? e.message : "AI analysis failed");
    } finally {
      setAnalyzing(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const save = async (publish: boolean) => {
    const payload = payloadFromForm(form);
    const schema = publish || isPublished ? jobPublishSchema : jobDraftSchema;
    const check = schema.safeParse(payload);
    if (!check.success) {
      const fe: Record<string, string> = {};
      for (const i of check.error.issues) fe[String(i.path[0])] ||= i.message;
      setErrors(fe);
      toast.error("Please fix the highlighted fields");
      return;
    }
    setErrors({});
    setSaving(true);
    try {
      let id = job?.id;
      if (job) {
        await adminJson(`/jobs/${job.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      } else {
        const res = await adminJson<{ job: { id: string } }>("/jobs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        id = res.job.id;
      }
      if (publish && id && !isPublished) {
        await adminJson(`/jobs/${id}/publish`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ published: true }) });
      }
      toast.success(publish ? "Job published" : "Job saved");
      onSaved();
    } catch (e) {
      if (e instanceof ApiError && e.fields) setErrors(e.fields);
      if (!(e instanceof AuthError)) toast.error(e instanceof Error ? e.message : "Failed to save job");
    } finally {
      setSaving(false);
    }
  };

  const busy = saving || analyzing;

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{job ? "Edit job" : "Publish New Job"}</DialogTitle>
          <DialogDescription>Upload a job description to auto-fill the form, review every field, then publish or save as draft.</DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-600">
            <div className="font-bold text-slate-800 flex items-center gap-1.5"><Sparkles className="size-3.5 text-[#FF6B00]" /> Upload JD to auto-fill</div>
            PDF, DOCX or TXT, up to 5 MB. AI extracts the fields; you review before posting.
          </div>
          <input ref={fileRef} type="file" accept=".pdf,.docx,.txt" className="hidden" onChange={(e) => void handleJd(e.target.files?.[0])} />
          <Button type="button" variant="outline" disabled={busy} onClick={() => fileRef.current?.click()}>
            {analyzing ? <><Loader2 className="size-4 animate-spin" /> Analyzing with AI…</> : <><Upload className="size-4" /> Choose file</>}
          </Button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Title *" error={errors.title} className="sm:col-span-2"><Input value={form.title} onChange={set("title")} /></Field>
          <Field label="Department" error={errors.department}><Input value={form.department} onChange={set("department")} /></Field>
          <Field label="Location" error={errors.location}><Input value={form.location} onChange={set("location")} /></Field>
          <Field label="Job type" error={errors.jobType}>
            <Select value={form.jobType || undefined} onValueChange={(v) => setForm((f) => ({ ...f, jobType: v }))}>
              <SelectTrigger><SelectValue placeholder="Select type" /></SelectTrigger>
              <SelectContent>{JOB_TYPES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Work mode" error={errors.workMode}>
            <Select value={form.workMode || undefined} onValueChange={(v) => setForm((f) => ({ ...f, workMode: v }))}>
              <SelectTrigger><SelectValue placeholder="Select mode" /></SelectTrigger>
              <SelectContent>{WORK_MODES.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}</SelectContent>
            </Select>
          </Field>
          <Field label="Experience required" error={errors.experience}><Input value={form.experience} onChange={set("experience")} placeholder="e.g. 2-4 Years" /></Field>
          <Field label="Salary range (optional)" error={errors.salaryRange}><Input value={form.salaryRange} onChange={set("salaryRange")} /></Field>
          <Field label="Openings" error={errors.openings}><Input type="number" min={1} max={999} value={form.openings} onChange={set("openings")} /></Field>
          <Field label="Application deadline (optional)" error={errors.deadline}><Input type="date" value={form.deadline} onChange={set("deadline")} /></Field>
          <Field label="Short summary" error={errors.summary} className="sm:col-span-2"><Textarea rows={2} value={form.summary} onChange={set("summary")} /></Field>
          <Field label="Full description" error={errors.description} className="sm:col-span-2"><Textarea rows={6} value={form.description} onChange={set("description")} /></Field>
          <Field label="Responsibilities (one per line)" error={errors.responsibilities}><Textarea rows={5} value={form.responsibilities} onChange={set("responsibilities")} /></Field>
          <Field label="Requirements (one per line)" error={errors.requirements}><Textarea rows={5} value={form.requirements} onChange={set("requirements")} /></Field>
          <Field label="Skills (one per line)" error={errors.skills}><Textarea rows={4} value={form.skills} onChange={set("skills")} /></Field>
          <Field label="Benefits (one per line)" error={errors.benefits}><Textarea rows={4} value={form.benefits} onChange={set("benefits")} /></Field>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          {isPublished ? (
            <Button disabled={busy} onClick={() => void save(false)}>{saving && <Loader2 className="size-4 animate-spin" />} Save changes</Button>
          ) : (
            <>
              <Button variant="outline" disabled={busy} onClick={() => void save(false)}>Save as draft</Button>
              <Button disabled={busy} onClick={() => void save(true)}>{saving && <Loader2 className="size-4 animate-spin" />} Publish</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
