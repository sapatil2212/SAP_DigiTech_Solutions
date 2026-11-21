import { Link } from "@tanstack/react-router";
import { useState, type InputHTMLAttributes, type ReactNode } from "react";
import { motion } from "motion/react";
import { AlertCircle, CheckCircle2, Eye, EyeOff } from "lucide-react";

const INPUT =
  "w-full h-9 rounded-lg border bg-slate-50/60 px-3 text-[13px] text-slate-900 outline-none transition placeholder:text-slate-400 focus:bg-white focus:ring-[3px]";
const OK = "border-slate-200 focus:border-[#FF6B00] focus:ring-[#FF6B00]/15";
const BAD = "border-red-300 focus:border-red-500 focus:ring-red-500/15";

export const inputClass = (invalid?: boolean) => `${INPUT} ${invalid ? BAD : OK}`;

const HIGHLIGHTS = [
  "Guided onboarding, saved at every step",
  "IT equipment and tool access prepared before day one",
  "Policies and agreements signed digitally",
  "Direct line to HR throughout",
];

/** Split-screen layout shared by /login and /signup. */
export function AuthShell({ title, subtitle, children, footer }: { title: string; subtitle: string; children: ReactNode; footer: ReactNode }) {
  return (
    <main className="min-h-screen grid lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] bg-white">
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#1B2240] p-12 text-white">
        <div className="pointer-events-none absolute -top-32 -right-24 size-[26rem] rounded-full bg-[#FF6B00]/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-24 size-[28rem] rounded-full bg-[#FF6B00]/10 blur-3xl" />
        <Link to="/" className="relative flex items-center gap-3">
          <img src="/logo/sap_logo.png" alt="SAP DigiTech Solutions" className="h-9 w-auto rounded bg-white p-1" />
          <span className="text-sm font-semibold tracking-wide text-white/80">Employee Portal</span>
        </Link>
        <div className="relative">
          <h2 className="text-2xl font-bold leading-tight tracking-tight">Welcome to the team behind great software.</h2>
          <p className="mt-3 max-w-md text-[13px] leading-relaxed text-white/70">
            Sign in to complete your onboarding, set up your workspace and get ready for your first day at SAP DigiTech Solutions.
          </p>
          <ul className="mt-8 space-y-3">
            {HIGHLIGHTS.map((h) => (
              <li key={h} className="flex items-start gap-2.5 text-[13px] text-white/85">
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-[#FF6B00]" />
                {h}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-white/50">© {new Date().getFullYear()} SAP DigiTech Solutions. Authorised employees only.</p>
      </aside>

      <section className="flex items-center justify-center px-5 py-10 sm:px-10">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-md"
        >
          <Link to="/" className="mb-8 flex items-center gap-2.5 lg:hidden">
            <img src="/logo/sap_logo.png" alt="SAP DigiTech Solutions" className="h-8 w-auto" />
          </Link>
          <h1 className="text-xl font-bold tracking-tight text-[#1B2240]">{title}</h1>
          <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
          <div className="mt-5">{children}</div>
          <div className="mt-5 text-center text-xs text-slate-500">{footer}</div>
        </motion.div>
      </section>
    </main>
  );
}

export function FormError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <motion.div
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700"
    >
      <AlertCircle className="mt-px size-4 shrink-0" />
      <span>{message}</span>
    </motion.div>
  );
}

export function Field({ id, label, error, hint, children }: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[11px] font-semibold text-slate-700">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-[11px] font-medium text-red-600">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-slate-400">{hint}</p>
      ) : null}
    </div>
  );
}

export function PasswordInput({ id, invalid, ...props }: InputHTMLAttributes<HTMLInputElement> & { id: string; invalid?: boolean }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input id={id} type={show ? "text" : "password"} aria-invalid={invalid || undefined} className={`${inputClass(invalid)} pr-10`} {...props} />
      <button
        type="button"
        onClick={() => setShow((v) => !v)}
        aria-label={show ? "Hide password" : "Show password"}
        className="absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
      >
        {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
      </button>
    </div>
  );
}

export function SubmitButton({ busy, busyLabel, children, disabled }: { busy: boolean; busyLabel: string; children: ReactNode; disabled?: boolean }) {
  return (
    <button
      type="submit"
      disabled={busy || disabled}
      className="inline-flex h-9 w-full cursor-pointer items-center justify-center gap-2 rounded-lg bg-[#FF6B00] text-[13px] font-semibold text-white shadow-md shadow-[#FF6B00]/20 transition-colors hover:bg-[#E05300] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {busy ? busyLabel : children}
    </button>
  );
}
