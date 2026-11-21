import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Check, CheckCircle2, ClipboardCheck, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Field, FormError, inputClass } from "./AuthShell";
import {
  ONBOARDING_STEPS,
  POLICIES,
  SOFTWARE_ACCESS,
  stepSchemas,
  type OnboardingData,
  type PublicEmployee,
  type StepDataKey,
} from "@/lib/employeeSchemas";

type FieldDef = {
  name: string;
  label: string;
  type?: "text" | "date" | "tel" | "number" | "select" | "textarea";
  options?: readonly string[];
  placeholder?: string;
  hint?: string;
  full?: boolean;
};

const FORM_FIELDS: Record<Exclude<StepDataKey, "policies">, FieldDef[]> = {
  personal: [
    { name: "dateOfBirth", label: "Date of birth", type: "date" },
    { name: "city", label: "City" },
    { name: "addressLine", label: "Current address", placeholder: "House / street / area", full: true },
  ],
  emergency: [
    { name: "contactName", label: "Contact name" },
    { name: "relationship", label: "Relationship", placeholder: "e.g. Spouse, Parent" },
    { name: "contactPhone", label: "Contact phone", type: "tel" },
  ],
  professional: [
    { name: "highestQualification", label: "Highest qualification", placeholder: "e.g. B.E. Computer Science" },
    { name: "totalExperienceYears", label: "Experience (years)", type: "number" },
    { name: "skills", label: "Key skills", placeholder: "e.g. Sales, CRM, negotiation", full: true },
  ],
  itSetup: [
    { name: "operatingSystem", label: "Preferred OS", type: "select", options: ["Windows", "macOS", "Linux"] },
    { name: "deviceRequirement", label: "Device", type: "select", options: ["Company laptop", "Own device (BYOD)"] },
  ],
};
const asStrings = (o: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries((o ?? {}) as Record<string, unknown>).map(([k, v]) => [k, v == null || Array.isArray(v) ? "" : String(v)]));

async function api(method: string, path: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    window.location.assign("/login");
  }
  return { ok: res.ok, status: res.status, data };
}

const firstIncomplete = (data: OnboardingData): number => {
  const keys = ONBOARDING_STEPS.slice(0, 5).map((s) => s.key as StepDataKey);
  const idx = keys.findIndex((k) => !data[k]);
  return idx === -1 ? 5 : idx;
};

export function OnboardingWizard({ initial, onChange }: { initial: PublicEmployee; onChange: (e: PublicEmployee) => void }) {
  const [employee, setEmployee] = useState(initial);
  const [step, setStep] = useState(() => firstIncomplete(initial.onboardingData));
  const [dir, setDir] = useState(1);

  const apply = (e: PublicEmployee) => {
    setEmployee(e);
    onChange(e);
  };
  const go = (n: number) => {
    setDir(n > step ? 1 : -1);
    setStep(n);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const done = (key: StepDataKey) => !!employee.onboardingData[key];
  const completed = ONBOARDING_STEPS.slice(0, 5).filter((s) => done(s.key as StepDataKey)).length;
  const percent = Math.round((completed / 5) * 100);
  const current = ONBOARDING_STEPS[step];

  return (
    <div className="grid gap-8 lg:grid-cols-[17rem_minmax(0,1fr)]">
      <aside className="lg:sticky lg:top-6 lg:self-start">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Onboarding progress</span>
            <span className="text-[#1B2240]">{percent}%</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
            <motion.div className="h-full rounded-full bg-[#FF6B00]" animate={{ width: `${percent}%` }} transition={{ duration: 0.4 }} />
          </div>
          <ol className="mt-5 space-y-1">
            {ONBOARDING_STEPS.map((s, i) => {
              const isDone = i < 5 ? done(s.key as StepDataKey) : false;
              const active = i === step;
              return (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => go(i)}
                    aria-current={active ? "step" : undefined}
                    className={`flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left transition ${active ? "bg-[#FF6B00]/10" : "hover:bg-slate-50"}`}
                  >
                    <span
                      className={`grid size-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
                        isDone ? "bg-emerald-500 text-white" : active ? "bg-[#FF6B00] text-white" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {isDone ? <Check className="size-3.5" /> : i + 1}
                    </span>
                    <span className={`text-[13px] ${active ? "font-semibold text-[#1B2240]" : "text-slate-600"}`}>{s.title}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      </aside>

      <section className="min-w-0">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FF6B00]">
            Step {step + 1} of {ONBOARDING_STEPS.length}
          </p>
          <h2 className="mt-0.5 text-lg font-bold tracking-tight text-[#1B2240]">{current.title}</h2>
          <p className="mt-0.5 text-xs text-slate-500">{current.description}</p>
          <div className="mt-5">
            <AnimatePresence mode="wait" custom={dir}>
              <motion.div
                key={current.key}
                initial={{ opacity: 0, x: 18 * dir }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -18 * dir }}
                transition={{ duration: 0.2 }}
              >
                {current.key === "policies" ? (
                  <PoliciesStep employee={employee} onSaved={(e) => { apply(e); go(step + 1); }} onBack={() => go(step - 1)} />
                ) : current.key === "review" ? (
                  <ReviewStep employee={employee} onSubmitted={apply} onEdit={go} />
                ) : (
                  <FormStep
                    key={current.key}
                    stepKey={current.key as Exclude<StepDataKey, "policies">}
                    employee={employee}
                    onSaved={(e) => { apply(e); go(step + 1); }}
                    onBack={step > 0 ? () => go(step - 1) : undefined}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </section>
    </div>
  );
}

function StepActions({ busy, onBack, next }: { busy: boolean; onBack?: () => void; next: string }) {
  return (
    <div className="mt-7 flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
      {onBack ? (
        <button type="button" onClick={onBack} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100">
          <ArrowLeft className="size-4" /> Back
        </button>
      ) : (
        <span />
      )}
      <button
        type="submit"
        disabled={busy}
        className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#FF6B00] px-5 text-[13px] font-semibold text-white shadow-md shadow-[#FF6B00]/20 transition-colors hover:bg-[#E05300] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : null}
        {busy ? "SavingÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦" : next}
        {!busy && <ArrowRight className="size-4" />}
      </button>
    </div>
  );
}

function useSave(stepKey: StepDataKey, onSaved: (e: PublicEmployee) => void) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = async (raw: unknown) => {
    setMessage("");
    const parsed = stepSchemas[stepKey].safeParse(raw);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) next[String(issue.path[0] ?? "form")] ||= issue.message;
      setErrors(next);
      setMessage("Please correct the highlighted fields");
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const { ok, data } = await api("PUT", "/api/employee/onboarding", { step: stepKey, data: parsed.data });
      if (ok) {
        toast.success("Progress saved");
        onSaved(data.employee);
      } else {
        if (data?.fields) setErrors(data.fields);
        setMessage(data?.error || "Could not save. Please try again.");
      }
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };
  return { busy, message, errors, setErrors, save };
}

function FormStep({
  stepKey,
  employee,
  onSaved,
  onBack,
}: {
  stepKey: Exclude<StepDataKey, "policies">;
  employee: PublicEmployee;
  onSaved: (e: PublicEmployee) => void;
  onBack?: () => void;
}) {
  const saved = employee.onboardingData[stepKey] as Record<string, unknown> | undefined;
  const [values, setValues] = useState<Record<string, string>>(() => asStrings(saved));
  const [software, setSoftware] = useState<string[]>(() => ((saved?.softwareAccess as string[] | undefined) ?? ["Company email & calendar"]));
  const { busy, message, errors, setErrors, save } = useSave(stepKey, onSaved);

  const set = (name: string, v: string) => {
    setValues((s) => ({ ...s, [name]: v }));
    if (errors[name]) setErrors((e) => ({ ...e, [name]: "" }));
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: Record<string, unknown> = { ...values };
    if (stepKey === "itSetup") payload.softwareAccess = software;
    save(payload);
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="grid gap-3.5 sm:grid-cols-2">
        {FORM_FIELDS[stepKey].map((f) => {
          const id = `ob-${stepKey}-${f.name}`;
          const common = { id, value: values[f.name] ?? "", "aria-invalid": !!errors[f.name] || undefined };
          return (
            <div key={f.name} className={f.full ? "sm:col-span-2" : undefined}>
              <Field id={id} label={f.label} error={errors[f.name]} hint={f.hint}>
                {f.type === "select" ? (
                  <select {...common} onChange={(e) => set(f.name, e.target.value)} className={inputClass(!!errors[f.name])}>
                    <option value="">SelectÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦</option>
                    {f.options!.map((o) => (
                      <option key={o} value={o}>{o}</option>
                    ))}
                  </select>
                ) : f.type === "textarea" ? (
                  <textarea {...common} rows={3} placeholder={f.placeholder} onChange={(e) => set(f.name, e.target.value)} className={`${inputClass(!!errors[f.name])} h-auto py-2.5`} />
                ) : (
                  <input {...common} type={f.type ?? "text"} min={f.type === "number" ? 0 : undefined} placeholder={f.placeholder} onChange={(e) => set(f.name, e.target.value)} className={inputClass(!!errors[f.name])} />
                )}
              </Field>
            </div>
          );
        })}
      </div>

      {stepKey === "itSetup" && (
        <fieldset className="mt-5">
          <legend className="mb-2 text-xs font-bold text-slate-700">Software & system access you need</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {SOFTWARE_ACCESS.map((s) => {
              const on = software.includes(s);
              return (
                <label key={s} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[13px] transition ${on ? "border-[#FF6B00] bg-[#FF6B00]/5" : "border-slate-200 hover:bg-slate-50"}`}>
                  <input type="checkbox" checked={on} onChange={() => setSoftware((cur) => (on ? cur.filter((x) => x !== s) : [...cur, s]))} className="size-4 accent-[#FF6B00]" />
                  {s}
                </label>
              );
            })}
          </div>
        </fieldset>
      )}

      <div className="mt-4"><FormError message={message} /></div>
      <StepActions busy={busy} onBack={onBack} next="Save & continue" />
    </form>
  );
}

function PoliciesStep({ employee, onSaved, onBack }: { employee: PublicEmployee; onSaved: (e: PublicEmployee) => void; onBack: () => void }) {
  const saved = employee.onboardingData.policies;
  const [accepted, setAccepted] = useState<string[]>(saved?.accepted ?? []);
  const [signatureName, setSignatureName] = useState(saved?.signatureName ?? "");
  const { busy, message, errors, setErrors, save } = useSave("policies", onSaved);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (signatureName.trim().toLowerCase() !== employee.fullName.trim().toLowerCase()) {
      setErrors({ signatureName: `Type your full name exactly as registered: ${employee.fullName}` });
      return;
    }
    save({ accepted, signatureName });
  };

  return (
    <form onSubmit={submit} noValidate>
      <div className="space-y-3">
        {POLICIES.map((p) => {
          const on = accepted.includes(p.key);
          return (
            <label key={p.key} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${on ? "border-[#FF6B00] bg-[#FF6B00]/5" : "border-slate-200 hover:bg-slate-50"}`}>
              <input type="checkbox" checked={on} onChange={() => setAccepted((cur) => (on ? cur.filter((x) => x !== p.key) : [...cur, p.key]))} className="mt-0.5 size-4 accent-[#FF6B00]" />
              <span>
                <span className="block text-[13px] font-semibold text-[#1B2240]">{p.title}</span>
                <span className="mt-0.5 block text-xs text-slate-600">{p.text}</span>
              </span>
            </label>
          );
        })}
      </div>
      {errors.accepted && <p className="mt-2 text-xs font-medium text-red-600">{errors.accepted}</p>}
      <div className="mt-5">
        <Field id="ob-signature" label="Digital signature" error={errors.signatureName} hint={`Type your full name (${employee.fullName}) to sign`}>
          <input
            id="ob-signature"
            value={signatureName}
            onChange={(e) => { setSignatureName(e.target.value); if (errors.signatureName) setErrors((x) => ({ ...x, signatureName: "" })); }}
            className={`${inputClass(!!errors.signatureName)} font-serif italic`}
          />
        </Field>
      </div>
      <div className="mt-4"><FormError message={message} /></div>
      <StepActions busy={busy} onBack={onBack} next="Accept & continue" />
    </form>
  );
}

function ReviewStep({ employee, onSubmitted, onEdit }: { employee: PublicEmployee; onSubmitted: (e: PublicEmployee) => void; onEdit: (n: number) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const d = employee.onboardingData;

  const sections = useMemo(
    () => [
      { title: "Account", step: -1, rows: [["Employee ID", employee.employeeCode], ["Name", employee.fullName], ["Email", employee.email], ["Department", employee.department], ["Job title", employee.designation]] },
      { title: "Personal details", step: 0, rows: d.personal ? [["Date of birth", d.personal.dateOfBirth], ["Address", `${d.personal.addressLine}, ${d.personal.city}`]] : [] },
      { title: "Emergency contact", step: 1, rows: d.emergency ? [["Contact", `${d.emergency.contactName} (${d.emergency.relationship})`], ["Phone", d.emergency.contactPhone]] : [] },
      { title: "Professional background", step: 2, rows: d.professional ? [["Qualification", d.professional.highestQualification], ["Experience", `${d.professional.totalExperienceYears} years`], ["Skills", d.professional.skills]] : [] },
      { title: "IT & workspace", step: 3, rows: d.itSetup ? [["Device", `${d.itSetup.deviceRequirement}, ${d.itSetup.operatingSystem}`], ["Access", d.itSetup.softwareAccess.join(", ") || "None selected"]] : [] },
      { title: "Policies", step: 4, rows: d.policies ? [["Accepted", `${d.policies.accepted.length} of ${POLICIES.length}`], ["Signed by", d.policies.signatureName]] : [] },
    ],
    [employee, d],
  );
  const incomplete = (["personal", "emergency", "professional", "itSetup", "policies"] as StepDataKey[]).filter((k) => !d[k]);

  const submit = async () => {
    setBusy(true);
    setMessage("");
    try {
      const { ok, data } = await api("POST", "/api/employee/onboarding/submit");
      if (ok) {
        toast.success("Onboarding submitted");
        onSubmitted(data.employee);
      } else setMessage(data?.error || "Could not submit. Please try again.");
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="space-y-4">
        {sections.map((s) => (
          <div key={s.title} className="rounded-xl border border-slate-200">
            <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
              <h3 className="text-[13px] font-semibold text-[#1B2240]">{s.title}</h3>
              {s.step >= 0 && (
                <button type="button" onClick={() => onEdit(s.step)} className="cursor-pointer text-xs font-semibold text-[#FF6B00] hover:underline">
                  {s.rows.length ? "Edit" : "Complete"}
                </button>
              )}
            </div>
            {s.rows.length ? (
              <dl className="divide-y divide-slate-100">
                {s.rows.map(([k, v]) => (
                  <div key={k} className="grid gap-1 px-3 py-1.5 text-[13px] sm:grid-cols-[9rem_1fr]">
                    <dt className="text-slate-500">{k}</dt>
                    <dd className="break-words text-slate-900">{v}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="px-4 py-3 text-sm text-amber-700">Not completed yet</p>
            )}
          </div>
        ))}
      </div>
      <div className="mt-4"><FormError message={message} /></div>
      <div className="mt-7 flex items-center justify-between gap-3 border-t border-slate-100 pt-5">
        <button type="button" onClick={() => onEdit(4)} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-slate-600 transition hover:bg-slate-100">
          <ArrowLeft className="size-4" /> Back
        </button>
        <button
          type="button"
          onClick={submit}
          disabled={busy || incomplete.length > 0}
          className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg bg-[#FF6B00] px-5 text-[13px] font-semibold text-white shadow-md shadow-[#FF6B00]/20 transition-colors hover:bg-[#E05300] disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ClipboardCheck className="size-4" />}
          {busy ? "SubmittingÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦" : "Submit onboarding"}
        </button>
      </div>
    </div>
  );
}

const NEXT_STEPS = [
  { title: "HR review", text: "HR verifies your details and prepares your employment records." },
  { title: "IT provisioning", text: "IT sets up your email, device and tool access based on your requests." },
  { title: "Day-one briefing", text: "You receive your first-day schedule and reporting manager details by email." },
];

export function OnboardingComplete({ employee }: { employee: PublicEmployee }) {
  const submitted = employee.onboardingSubmittedAt
    ? new Date(employee.onboardingSubmittedAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })
    : "";
  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-200 bg-white p-8 text-center sm:p-10">
      <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-50 text-emerald-600">
        <CheckCircle2 className="size-9" />
      </div>
      <h2 className="mt-5 text-xl font-bold tracking-tight text-[#1B2240]">You're all set, {employee.fullName.split(" ")[0]}</h2>
      <p className="mt-1.5 text-xs text-slate-500">
        Onboarding submitted{submitted ? ` on ${submitted}` : ""}. Your employee ID is <strong className="text-[#1B2240]">{employee.employeeCode}</strong>.
      </p>
      <ol className="mt-8 space-y-4 text-left">
        {NEXT_STEPS.map((n, i) => (
          <li key={n.title} className="flex gap-4 rounded-xl border border-slate-100 bg-slate-50/60 p-4">
            <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[#1B2240] text-xs font-bold text-white">{i + 1}</span>
            <span>
              <span className="block text-sm font-semibold text-[#1B2240]">{n.title}</span>
              <span className="block text-sm text-slate-600">{n.text}</span>
            </span>
          </li>
        ))}
      </ol>
      <p className="mt-6 inline-flex items-center gap-2 text-xs text-slate-400">
        <ShieldCheck className="size-4" /> Your details are stored securely and shared only with HR and IT.
      </p>
    </div>
  );
}
