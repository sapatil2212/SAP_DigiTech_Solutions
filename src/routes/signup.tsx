import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { toast } from "sonner";
import { getEmployeeSession } from "@/api/employeeAuthFn";
import { AuthShell, Field, FormError, PasswordInput, SubmitButton, inputClass } from "@/components/employee/AuthShell";
import { homePathFor, signupSchema } from "@/lib/employeeSchemas";

export const Route = createFileRoute("/signup")({
  beforeLoad: async () => {
    const { employee } = await getEmployeeSession();
    if (employee) throw redirect({ to: homePathFor(employee) });
  },
  component: SignupPage,
  head: () => ({
    meta: [{ title: "Employee Sign Up — SAP DigiTech Solutions" }, { name: "robots", content: "noindex, nofollow" }],
  }),
});

const EMPTY = { fullName: "", email: "", phone: "", department: "", designation: "", password: "", accessCode: "" };

function SignupPage() {
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [config, setConfig] = useState<{ requiresAccessCode: boolean; allowedEmailDomains: string[] }>({
    requiresAccessCode: false,
    allowedEmailDomains: [],
  });

  useEffect(() => {
    fetch("/api/employee/config")
      .then((r) => (r.ok ? r.json() : null))
      .then((c) => c && setConfig(c))
      .catch(() => undefined);
  }, []);

  const set = (key: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    if (errors[key]) setErrors((er) => ({ ...er, [key]: "" }));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setMessage("");
    const parsed = signupSchema.safeParse(form);
    const next: Record<string, string> = {};
    if (!parsed.success) {
      for (const issue of parsed.error.issues) next[String(issue.path[0])] ||= issue.message;
    }
    if (config.requiresAccessCode && !form.accessCode.trim()) next.accessCode = "Company access code is required";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      const res = await fetch("/api/employee/signup", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.authenticated) {
        toast.success("Account created");
        window.location.assign(homePathFor(data.employee));
        return;
      }
      if (data?.fields) setErrors(data.fields);
      setMessage(data?.error || `Sign up failed (${res.status})`);
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  const text = (key: keyof typeof EMPTY, id: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}, hint?: string) => (
    <Field id={id} label={label} error={errors[key]} hint={hint}>
      <input id={id} value={form[key]} onChange={set(key)} className={inputClass(!!errors[key])} aria-invalid={!!errors[key] || undefined} {...props} />
    </Field>
  );

  return (
    <AuthShell
      title="Create your employee account"
      subtitle="A few details to get you started."
      footer={
        <>
          Already registered?{" "}
          <Link to="/login" className="font-semibold text-[#FF6B00] hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5" noValidate>
        {text("fullName", "su-name", "Full name", { autoComplete: "name", autoFocus: true })}
        {text(
          "email",
          "su-email",
          "Work email",
          { type: "email", autoComplete: "email", placeholder: "you@company.com" },
          config.allowedEmailDomains.length ? `Use your ${config.allowedEmailDomains.map((d) => "@" + d).join(" or ")} address` : undefined,
        )}
        {text("phone", "su-phone", "Mobile number", { type: "tel", autoComplete: "tel", placeholder: "+91 98765 43210" })}
        <div className="grid gap-3.5 sm:grid-cols-2">
          {text("department", "su-dept", "Department", { placeholder: "e.g. Sales, Engineering" })}
          {text("designation", "su-title", "Job title", { placeholder: "e.g. Sales Executive" })}
        </div>
        <Field id="su-pass" label="Password" error={errors.password} hint="10+ characters with upper, lower and a number">
          <PasswordInput id="su-pass" autoComplete="new-password" value={form.password} onChange={set("password")} invalid={!!errors.password} />
        </Field>
        {config.requiresAccessCode && text("accessCode", "su-code", "Company access code", { autoComplete: "off" })}
        <FormError message={message} />
        <SubmitButton busy={busy} busyLabel="Creating account…">
          <span className="inline-flex items-center gap-2">
            Create account <ArrowRight className="size-3.5" />
          </span>
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
