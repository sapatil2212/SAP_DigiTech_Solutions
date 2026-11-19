import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { motion, AnimatePresence } from "motion/react";
import { ArrowRight, CheckCircle2, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { applicationFieldsSchema, validateCvFileClient } from "@/lib/careersSchemas";

const formSchema = applicationFieldsSchema.omit({ jobId: true }).extend({
  cv: z.custom<File>((v) => v instanceof File, "CV is required").superRefine((file, ctx) => {
    const msg = validateCvFileClient(file);
    if (msg) ctx.addIssue({ code: z.ZodIssueCode.custom, message: msg });
  }),
});
type FormValues = z.input<typeof formSchema>;

const inputCls =
  "w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:border-slate-900 transition-colors";

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="block text-xs font-bold text-slate-700 mb-1">{label}</label>
      {children}
      {error && <p className="text-[0.7rem] text-red-600 mt-1">{error}</p>}
    </div>
  );
}

export function ApplyJobModal({
  open, onClose, jobId, jobTitle, jobMeta,
}: { open: boolean; onClose: () => void; jobId: string; jobTitle: string; jobMeta?: string }) {
  const [done, setDone] = useState(false);
  const {
    register, handleSubmit, setValue, setError, reset, formState: { errors, isSubmitting },
  } = useForm<FormValues>({ resolver: zodResolver(formSchema) as any });
  const [cvName, setCvName] = useState("");

  useEffect(() => {
    if (!open && done) {
      setDone(false);
      reset();
      setCvName("");
    }
  }, [open, done, reset]);

  const onSubmit = async (values: FormValues) => {
    const fd = new FormData();
    fd.append("jobId", jobId);
    for (const [k, v] of Object.entries(values)) {
      if (k === "cv") fd.append("cv", v as File);
      else fd.append(k, (v as string | undefined) ?? "");
    }
    try {
      const res = await fetch("/api/careers/apply", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setDone(true);
        return;
      }
      if (res.status === 400 && data?.fields) {
        for (const [field, message] of Object.entries(data.fields as Record<string, string>)) {
          setError(field as keyof FormValues, { message });
        }
      }
      toast.error(data?.error || "Could not submit your application");
    } catch {
      toast.error("Network error, please try again");
    }
  };

  const err = (k: keyof FormValues) => errors[k]?.message as string | undefined;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            onClick={() => !isSubmitting && onClose()}
            className="absolute inset-0 bg-slate-900/60 backdrop-blur-xs"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 16 }}
            role="dialog" aria-modal="true" aria-label={`Apply for ${jobTitle}`}
            className="relative z-10 w-full max-w-xl bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-100 max-h-[90vh] overflow-y-auto"
          >
            <button type="button" onClick={onClose} aria-label="Close"
              className="absolute top-5 right-5 size-8 rounded-full bg-slate-100 hover:bg-slate-200 grid place-items-center text-slate-500 transition-colors">
              <X className="size-4" />
            </button>

            {done ? (
              <div className="text-center py-8 space-y-4">
                <div className="size-14 rounded-full bg-emerald-100 text-emerald-600 grid place-items-center mx-auto">
                  <CheckCircle2 className="size-8" />
                </div>
                <h3 className="text-2xl font-extrabold text-slate-900">Application received</h3>
                <p className="text-sm text-slate-600 max-w-xs mx-auto">
                  Thank you. Our talent team will review your profile and reach out soon.
                </p>
                <button type="button" onClick={onClose} className="btn-primary cursor-pointer">Close</button>
              </div>
            ) : (
              <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
                <div>
                  <span className="text-[0.68rem] font-bold uppercase tracking-wider text-[#FF6B00]">Applying For</span>
                  <h3 className="text-xl font-extrabold text-slate-900 tracking-tight">{jobTitle}</h3>
                  {jobMeta && <p className="text-xs text-slate-500">{jobMeta}</p>}
                </div>

                <div className="space-y-3 pt-2">
                  <Field label="Full Name *" error={err("fullName")}>
                    <input className={inputCls} placeholder="Enter your name" {...register("fullName")} />
                  </Field>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Field label="Email *" error={err("email")}>
                      <input type="email" className={inputCls} placeholder="name@company.com" {...register("email")} />
                    </Field>
                    <Field label="Phone / WhatsApp *" error={err("phone")}>
                      <input type="tel" className={inputCls} placeholder="+91 98765 43210" {...register("phone")} />
                    </Field>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Field label="Current Location *" error={err("currentLocation")}>
                      <input className={inputCls} placeholder="City" {...register("currentLocation")} />
                    </Field>
                    <Field label="Total Experience *" error={err("totalExperience")}>
                      <input className={inputCls} placeholder="e.g. 3 years" {...register("totalExperience")} />
                    </Field>
                  </div>
                  <Field label="Current Company & Role *" error={err("currentCompanyRole")}>
                    <input className={inputCls} placeholder="e.g. Acme Corp, Software Engineer" {...register("currentCompanyRole")} />
                  </Field>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <Field label="Notice Period *" error={err("noticePeriod")}>
                      <input className={inputCls} placeholder="e.g. 30 days" {...register("noticePeriod")} />
                    </Field>
                    <Field label="Current CTC" error={err("currentCtc")}>
                      <input className={inputCls} placeholder="e.g. 6 LPA" {...register("currentCtc")} />
                    </Field>
                    <Field label="Expected CTC *" error={err("expectedCtc")}>
                      <input className={inputCls} placeholder="e.g. 8 LPA" {...register("expectedCtc")} />
                    </Field>
                  </div>
                  <Field label="LinkedIn / Portfolio URL" error={err("linkedin")}>
                    <input className={inputCls} placeholder="https://linkedin.com/in/username" {...register("linkedin")} />
                  </Field>
                  <Field label="Cover note" error={err("coverNote")}>
                    <textarea rows={3} className={`${inputCls} resize-none`} placeholder="Tell us a little about your experience..." {...register("coverNote")} />
                  </Field>
                  <Field label="CV / Resume * (PDF, DOC, DOCX, max 5 MB)" error={err("cv")}>
                    <input
                      type="file"
                      accept=".pdf,.doc,.docx"
                      className={`${inputCls} file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-1 file:text-xs file:font-semibold`}
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        setCvName(f?.name ?? "");
                        setValue("cv", f as File, { shouldValidate: true });
                      }}
                    />
                    {cvName && <p className="text-[0.7rem] text-slate-500 mt-1 truncate">{cvName}</p>}
                  </Field>

                  {/* Honeypot */}
                  <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
                    <label>Website<input tabIndex={-1} autoComplete="off" {...register("website")} /></label>
                  </div>
                </div>

                <div className="pt-2">
                  <button type="submit" disabled={isSubmitting} className="w-full btn-primary justify-center cursor-pointer disabled:opacity-60">
                    {isSubmitting ? <><Loader2 className="size-4 animate-spin" /> Submitting…</> : <>Submit Application <ArrowRight className="size-4" /></>}
                  </button>
                  <p className="text-[0.65rem] text-slate-400 text-center mt-2">Direct review by founders • We respect your privacy</p>
                </div>
              </form>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
