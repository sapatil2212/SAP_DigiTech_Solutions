import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Field, FormError, PasswordInput, SubmitButton } from "./AuthShell";
import { passwordSchema, type PublicEmployee } from "@/lib/employeeSchemas";

export function ProfilePage({ employee }: { employee: PublicEmployee }) {
  const [manager, setManager] = useState<{ fullName: string; email: string } | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [fieldError, setFieldError] = useState("");

  useEffect(() => {
    fetch("/api/sales/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setManager(d.manager))
      .catch(() => undefined);
  }, []);

  const rows: Array<[string, string]> = [
    ["Employee ID", employee.employeeCode],
    ["Role", employee.role === "manager" ? "Sales Manager" : "Sales Executive"],
    ["Email", employee.email],
    ["Mobile", employee.phone],
    ["Department", employee.department],
    ["Designation", employee.designation],
    ["Joining date", employee.joiningDate ?? "—"],
    ["Reporting manager", manager?.fullName ?? "—"],
    ["Sales territory", employee.territory ?? "—"],
  ];

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage("");
    const parsed = passwordSchema.safeParse(next);
    if (!parsed.success) return setFieldError(parsed.error.issues[0].message);
    setFieldError("");
    setBusy(true);
    try {
      const res = await fetch("/api/employee/password", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success("Password changed");
        setCurrent("");
        setNext("");
      } else setMessage(data?.error || "Could not change password");
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-xl font-bold tracking-tight text-[#1B2240]">My profile</h1>
      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section className="rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-2.5 text-[13px] font-semibold text-[#1B2240]">Employment details</h2>
          <dl className="divide-y divide-slate-100">
            {rows.map(([k, v]) => (
              <div key={k} className="grid gap-1 px-4 py-2 text-[13px] sm:grid-cols-[9rem_1fr]">
                <dt className="text-slate-500">{k}</dt>
                <dd className="break-words text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-400">To change these details, contact HR.</p>
        </section>

        <form onSubmit={submit} noValidate className="space-y-3.5 self-start rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-[13px] font-semibold text-[#1B2240]">Change password</h2>
          <Field id="pw-current" label="Current password">
            <PasswordInput id="pw-current" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field id="pw-new" label="New password" error={fieldError} hint="10+ characters with upper, lower and a number">
            <PasswordInput id="pw-new" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} invalid={!!fieldError} />
          </Field>
          <FormError message={message} />
          <SubmitButton busy={busy} busyLabel="Saving…" disabled={!current || !next}>
            Update password
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}
