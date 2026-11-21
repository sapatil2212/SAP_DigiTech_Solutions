import { createFileRoute, Link, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { ArrowRight, Mail } from "lucide-react";
import { toast } from "sonner";
import { getEmployeeSession } from "@/api/employeeAuthFn";
import { homePathFor } from "@/lib/employeeSchemas";
import { AuthShell, Field, FormError, PasswordInput, SubmitButton, inputClass } from "@/components/employee/AuthShell";

export const Route = createFileRoute("/login")({
  beforeLoad: async () => {
    const { employee } = await getEmployeeSession();
    if (employee) throw redirect({ to: homePathFor(employee) });
  },
  component: LoginPage,
  head: () => ({
    meta: [{ title: "Employee Login â€” SAP DigiTech Solutions" }, { name: "robots", content: "noindex, nofollow" }],
  }),
});

function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/employee/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.authenticated) {
        toast.success("Signed in");
        // Full navigation so the server re-checks the new session cookie.
        window.location.assign(homePathFor(data.employee));
        return;
      }
      setMessage(data?.error || `Sign in failed (${res.status})`);
      setPassword("");
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Employee sign in"
      subtitle="Access your onboarding checklist and employee portal."
      footer={
        <>
          New to SAP DigiTech?{" "}
          <Link to="/signup" className="font-semibold text-[#FF6B00] hover:underline">
            Create your account
          </Link>
        </>
      }
    >
      <form onSubmit={submit} className="space-y-3.5" noValidate>
        <Field id="login-email" label="Work email">
          <div className="relative">
            <Mail className="absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" />
            <input
              id="login-email"
              type="email"
              autoComplete="username"
              autoFocus
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@company.com"
              className={`${inputClass()} pl-9`}
            />
          </div>
        </Field>
        <Field id="login-password" label="Password">
          <PasswordInput
            id="login-password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter your password"
          />
        </Field>
        <FormError message={message} />
        <SubmitButton busy={busy} busyLabel="Signing inâ€¦" disabled={!email.trim() || !password}>
          <span className="inline-flex items-center gap-2">
            Sign in <ArrowRight className="size-4" />
          </span>
        </SubmitButton>
      </form>
      <p className="mt-5 text-center text-[11px] text-slate-400">Forgot your password? Contact HR or the IT helpdesk to have it reset.</p>
    </AuthShell>
  );
}
