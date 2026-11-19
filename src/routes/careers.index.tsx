import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { Nav, Footer } from "./index";
import { motion, useReducedMotion } from "motion/react";
import {
  MapPin, Clock, ArrowRight, Send, Trophy, Code2, Building2, Rocket, Briefcase, AlertCircle, Zap, TrendingUp, Leaf,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type { PublicJob } from "@/lib/careersSchemas";

export const Route = createFileRoute("/careers/")({ component: CareersPage });

function CareersPage() {
  const reduceMotion = useReducedMotion();
  const [selectedDept, setSelectedDept] = useState<string>("All");
  const [jobs, setJobs] = useState<PublicJob[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback((signal?: AbortSignal) => {
    setState("loading");
    fetch("/api/careers/jobs", { signal })
      .then((r) => {
        if (!r.ok) throw new Error("Request failed");
        return r.json();
      })
      .then((data: { jobs: PublicJob[] }) => {
        setJobs(data.jobs);
        setState("ready");
      })
      .catch((e) => {
        if (e?.name !== "AbortError") setState("error");
      });
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    load(ctrl.signal);
    return () => ctrl.abort();
  }, [load]);

  const departments = Array.from(new Set(jobs.map((j) => j.department)));
  const activeDept = selectedDept === "All" || departments.includes(selectedDept) ? selectedDept : "All";
  const filteredJobs = activeDept === "All" ? jobs : jobs.filter((j) => j.department === activeDept);
  const openRolesLabel = jobs.length === 0 ? "No open roles right now" : `${jobs.length} Open ${jobs.length === 1 ? "Role" : "Roles"}`;
  return (
    <main className="min-h-screen bg-[#FDFDFC] text-slate-900 overflow-x-clip pt-24 md:pt-28">
      <Nav />

      {/* Hero Section */}
      <section className="relative py-8 md:py-10 overflow-hidden">
        <motion.div
          className="container-1280 relative z-10 text-center max-w-3xl mx-auto"
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: "easeOut" }}
        >
          <div className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-3 py-1 rounded-full bg-slate-900/[0.04] border border-slate-900/10 text-slate-800 text-[0.7rem] sm:text-xs font-semibold tracking-wide">
            <span className="size-1.5 rounded-full bg-emerald-500 motion-safe:animate-pulse" />
            <span>We Are Hiring</span>
            <span className="text-slate-300" aria-hidden="true">|</span>
            <span className="text-slate-500 font-medium">Pune Ã‚Â· Nashik Ã‚Â· Mumbai</span>
          </div>

          <h1 className="mt-4 text-3xl sm:text-4xl lg:text-5xl font-extrabold text-[#1B2240] tracking-tight leading-[1.12] text-balance">
            Build the Future of Digital India.
          </h1>
          <p className="mt-2 text-sm sm:text-base font-semibold bg-gradient-to-r from-[#FF6B00] via-[#E05300] to-[#1B2240] bg-clip-text text-transparent">
            High Impact. High Autonomy.
          </p>

          <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl mx-auto text-pretty">
            Join a small, world-class team engineering modern growth engines, AI automations, and purpose-built software systems for ambitious businesses.
          </p>

          <ul className="mt-5 flex flex-wrap items-center justify-center gap-2 text-xs font-medium text-slate-700">
            <li className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
              <Zap className="size-3.5 text-[#FF6B00]" aria-hidden="true" />
              {state === "loading" ? "Checking open rolesÃ¢â‚¬Â¦" : openRolesLabel}
            </li>
            <li className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
              <MapPin className="size-3.5 text-[#FF6B00]" aria-hidden="true" /> 3 Hub Cities
            </li>
            <li className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
              <TrendingUp className="size-3.5 text-[#FF6B00]" aria-hidden="true" /> Profit Sharing
            </li>
            <li className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-sm">
              <Leaf className="size-3.5 text-[#FF6B00]" aria-hidden="true" /> Hybrid Flexibility
            </li>
          </ul>
        </motion.div>
      </section>
      {/* Studio Culture Bento Grid */}
      <section className="py-10 bg-slate-50/70 border-t border-b border-slate-200/70">
        <div className="container-1280">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <span className="text-xs font-bold uppercase tracking-[0.18em] text-[#FF6B00]">Why SAP DigiTech</span>
            <h2 className="mt-2 text-xl sm:text-2xl font-extrabold text-[#1B2240] tracking-tight">
              An Engineering & Growth Culture Built to Compound
            </h2>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
            {[
              { title: "High Autonomy", desc: "No red tape or endless meetings. Take complete ownership of projects from day one.", icon: Rocket, color: "text-emerald-600", bg: "bg-emerald-50" },
              { title: "Transparent Upside", desc: "Competitive base packages + direct profit-sharing bonuses when your client projects scale.", icon: Trophy, color: "text-[#FF6B00]", bg: "bg-orange-50" },
              { title: "Modern Tech Stack", desc: "Work with premier AI models (Claude, OpenAI), modern web frameworks, and clean codebases.", icon: Code2, color: "text-sky-600", bg: "bg-sky-50" },
              { title: "Multi-Hub Flexibility", desc: "Hybrid setups across Pune, Nashik, and Mumbai with flexible work-from-home options.", icon: Building2, color: "text-indigo-600", bg: "bg-indigo-50" },
            ].map((card, i) => (
              <div key={i} className="p-6 rounded-2xl bg-white border border-slate-200/80 shadow-sm hover:shadow-md transition-all">
                <div className={["size-10 rounded-xl grid place-items-center mb-4", card.bg, card.color].join(" ")}>
                  <card.icon className="size-5" />
                </div>
                <h3 className="text-base font-bold text-slate-900 tracking-tight">{card.title}</h3>
                <p className="mt-2 text-xs text-slate-600 leading-relaxed">{card.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Open Positions Section */}
      <section id="positions" className="py-12 md:py-14 bg-white">
        <div className="container-1280 max-w-5xl mx-auto">
          {/* Section Header with Department Filter */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-8 border-b border-slate-200">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-[#1B2240] tracking-tight">Open Opportunities</h2>
              <p className="text-xs sm:text-sm text-slate-500 mt-1">Explore available roles and submit your application in under 2 minutes.</p>
            </div>

            {/* Department Filter Pills */}
            <div className="flex flex-wrap gap-1.5">
              {["All", ...departments].map((dept) => (
                <button
                  key={dept}
                  type="button"
                  onClick={() => setSelectedDept(dept)}
                  className={[
                    "px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer",
                    activeDept === dept
                      ? "bg-slate-900 text-white shadow-sm"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  ].join(" ")}
                >
                  {dept} ({dept === "All" ? jobs.length : jobs.filter((j) => j.department === dept).length})
                </button>
              ))}            </div>
          </div>

          {/* Job Listings List */}
          <div className="mt-8 space-y-4">
            {state === "loading" && [0, 1, 2].map((i) => (
              <div key={i} className="rounded-2xl border border-slate-200/80 bg-white p-6 space-y-3">
                <Skeleton className="h-4 w-1/3" />
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </div>
            ))}

            {state === "error" && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center space-y-3">
                <AlertCircle className="size-7 text-slate-400 mx-auto" />
                <p className="text-xs sm:text-sm text-slate-600">We couldn't load open positions right now.</p>
                <button type="button" onClick={() => load()} className="btn-primary cursor-pointer">Try again</button>
              </div>
            )}

            {state === "ready" && jobs.length === 0 && (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center space-y-2">
                <Briefcase className="size-7 text-slate-400 mx-auto" />
                <h3 className="text-base font-extrabold text-slate-900">No open roles right now</h3>
                <p className="text-xs sm:text-sm text-slate-600 max-w-md mx-auto">New roles are posted here as soon as they open. Meanwhile, tell us about yourself and we'll reach out when something fits.</p>
                <Link to="/contact" className="btn-primary !h-9 !px-4 !text-xs mt-2 inline-flex">
                  Send your CV / get in touch <ArrowRight className="size-3.5" />
                </Link>
              </div>
            )}

            {state === "ready" && filteredJobs.map((job, i) => (
              <motion.div
                key={job.id}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, delay: Math.min(i, 8) * 0.05 }}
              >
                <Link
                  to="/careers/$jobId"
                  params={{ jobId: job.id }}
                  className="block rounded-2xl border border-slate-200/80 bg-white hover:border-slate-800 hover:shadow-md transition-all p-6"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[0.68rem] font-bold uppercase tracking-wider">
                          {job.department}
                        </span>
                        <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
                          <MapPin className="size-3 text-slate-400" /> {job.location}
                        </span>
                        <span className="text-xs font-medium text-slate-500 flex items-center gap-1">
                          <Clock className="size-3 text-slate-400" /> {job.experience}
                        </span>
                      </div>
                      <h3 className="text-lg font-extrabold text-slate-900 tracking-tight">{job.title}</h3>
                      {job.salaryRange && <p className="text-xs font-mono font-semibold text-[#FF6B00]">{job.salaryRange}</p>}
                      <p className="text-xs sm:text-sm text-slate-600 leading-relaxed line-clamp-2">{job.summary}</p>
                    </div>
                    <span className="btn-primary !h-9 !px-4 !text-xs self-end sm:self-center shrink-0">
                      View &amp; Apply <ArrowRight className="size-3.5" />
                    </span>
                  </div>
                </Link>
              </motion.div>
            ))}
          </div>
          {/* Open Application Callout */}
          <div className="mt-12 p-6 md:p-7 rounded-3xl bg-[#0B1220] border border-slate-800 text-white flex flex-col md:flex-row items-center justify-between gap-6 shadow-xl">
            <div className="space-y-2 text-center md:text-left">
              <span className="text-xs font-bold uppercase tracking-[0.16em] text-[#FF6B00]">Spontaneous Application</span>
              <h3 className="text-lg sm:text-xl font-extrabold tracking-tight">Don't see your specific role?</h3>
              <p className="text-xs text-slate-400 max-w-lg leading-relaxed">
                We're always excited to connect with exceptional engineers, marketers, and growth strategists. Send us your portfolio and tell us how you'd create leverage for our clients.
              </p>
            </div>

            <a
              href="mailto:sapdigitechsolutions@gmail.com?subject=Spontaneous Application - SAP DigiTech Solutions"
              className="btn-primary shrink-0"
            >
              Send Open Application <Send className="size-4" />
            </a>
          </div>
        </div>
      </section>

      <Footer />
    </main>
  );
}
