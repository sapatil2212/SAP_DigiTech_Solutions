import { createFileRoute, redirect } from "@tanstack/react-router";
import { useState } from "react";
import { motion } from "motion/react";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { getAdminSession } from "@/api/adminAuthFn";
import { sanitizeRedirect } from "@/lib/adminSession";

export const Route = createFileRoute("/admin-login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
  // Already signed in: go straight to the dashboard (or the validated redirect target).
  beforeLoad: async ({ search }) => {
    const session = await getAdminSession();
    if (session.authenticated) {
      throw redirect({ href: sanitizeRedirect(search.redirect) });
    }
  },
  component: AdminLoginPage,
  head: () => ({
    meta: [
      { title: "Admin Login — SAP DigiTech Solutions" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
});

function AdminLoginPage() {
  const search = Route.useSearch();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.authenticated) {
        toast.success("Signed in");
        // Full navigation so the server re-checks the new session cookie.
        window.location.assign(sanitizeRedirect(search.redirect));
        return;
      }
      const text =
        data?.error ||
        (res.status === 401 ? "Invalid email or password" : `Sign in failed (${res.status})`);
      setMessage(text);
      toast.error(text);
      setPassword("");
    } catch {
      setMessage("Network error, please try again");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen relative overflow-hidden bg-[#1B2240] flex items-center justify-center px-4 py-10">
      <div className="pointer-events-none absolute -top-40 -right-32 size-[28rem] rounded-full bg-[#FF6B00]/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-48 -left-32 size-[30rem] rounded-full bg-[#FF6B00]/10 blur-3xl" />

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full max-w-md"
      >
        <div className="rounded-3xl bg-white shadow-2xl shadow-black/30 p-7 sm:p-9">
          <div className="flex flex-col items-center text-center">
            <motion.div
              initial={{ scale: 0.7, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.15, type: "spring", stiffness: 260, damping: 18 }}
              className="size-14 rounded-2xl bg-[#FF6B00] text-white grid place-items-center shadow-lg shadow-[#FF6B00]/30"
            >
              <ShieldCheck className="size-7" />
            </motion.div>
            <h1 className="mt-5 text-2xl font-bold tracking-tight text-[#1B2240]">Super Admin Login</h1>
            <p className="mt-1.5 text-sm text-slate-500">Sign in to manage the SAP DigiTech dashboard.</p>
          </div>

          <form onSubmit={submit} className="mt-7 space-y-4" noValidate>
            <div>
              <label htmlFor="admin-email" className="block text-xs font-bold text-slate-700 mb-1.5">
                Email
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
                <input
                  id="admin-email"
                  type="email"
                  autoComplete="username"
                  autoFocus
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="admin@example.com"
                  className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-3 text-sm text-slate-900 outline-none transition focus:border-[#FF6B00] focus:bg-white focus:ring-4 focus:ring-[#FF6B00]/15"
                />
              </div>
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-xs font-bold text-slate-700 mb-1.5">
                Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-slate-400" />
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full h-11 rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-11 text-sm text-slate-900 outline-none transition focus:border-[#FF6B00] focus:bg-white focus:ring-4 focus:ring-[#FF6B00]/15"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </div>

            {message && (
              <motion.div
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
              >
                <AlertCircle className="size-4 shrink-0 mt-px" />
                <span>{message}</span>
              </motion.div>
            )}

            <motion.button
              type="submit"
              disabled={busy || !email.trim() || !password}
              whileHover={{ scale: busy ? 1 : 1.015 }}
              whileTap={{ scale: 0.98 }}
              className="w-full h-11 rounded-xl bg-[#FF6B00] hover:bg-[#E05300] disabled:opacity-60 disabled:cursor-not-allowed text-white text-sm font-semibold shadow-lg shadow-[#FF6B00]/25 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              {busy ? (
                <>
                  <Loader2 className="size-4 animate-spin" /> Signing in…
                </>
              ) : (
                <>
                  Sign in <ArrowRight className="size-4" />
                </>
              )}
            </motion.button>
          </form>

          <p className="mt-6 text-center text-[11px] text-slate-400">
            Restricted area. Authorized personnel only.
          </p>
        </div>
      </motion.div>
    </main>
  );
}
