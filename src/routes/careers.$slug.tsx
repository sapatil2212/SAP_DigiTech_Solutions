import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  ArrowLeft, ArrowRight, Briefcase, Calendar, Check, Clock, MapPin, Users, Wallet, Laptop,
} from "lucide-react";
import { Nav, Footer } from "./index";
import { ApplyJobModal } from "@/components/ApplyJobModal";
import { getPublicJob } from "@/api/careersFn";

const SITE_ORIGIN = "https://sapdigitechsolutions.in";

export const Route = createFileRoute("/careers/$slug")({
  loader: ({ params }) => getPublicJob({ data: params.slug }),
  head: ({ loaderData }) => {
    const job = loaderData?.job;
    if (!job) {
      return { meta: [{ title: "Job not found — Careers | SAP DigiTech Solutions" }] };
    }
    const title = `${job.title} — Careers | SAP DigiTech Solutions`;
    const description = job.summary.slice(0, 160);
    return {
      meta: [
        { title },
        { name: "description", content: description },
        { property: "og:title", content: title },
        { property: "og:description", content: description },
        { property: "og:type", content: "website" },
        { property: "og:url", content: `${SITE_ORIGIN}/careers/${job.slug}` },
      ],
      links: [{ rel: "canonical", href: `${SITE_ORIGIN}/careers/${job.slug}` }],
    };
  },
  component: JobDetailPage,
  notFoundComponent: () => <ClosedState />,
  errorComponent: () => <ClosedState />,
});

function ClosedState({ title }: { title?: string }) {
  return (
    <main className="min-h-screen bg-[#FDFDFC] text-slate-900 pt-28 md:pt-32">
      <Nav />
      <section className="container-1280 max-w-2xl mx-auto py-20 text-center">
        <div className="size-14 rounded-full bg-slate-100 grid place-items-center mx-auto mb-5 text-slate-500">
          <Briefcase className="size-7" />
        </div>
        <h1 className="text-3xl font-extrabold text-[#1B2240] tracking-tight">This position is no longer open</h1>
        {title && <p className="mt-2 text-sm text-slate-500">{title}</p>}
        <p className="mt-3 text-slate-600">It may have been filled, closed or removed. Have a look at our other roles.</p>
        <Link to="/careers" className="btn-primary mt-8 inline-flex">View open roles <ArrowRight className="size-4" /></Link>
      </section>
      <Footer />
    </main>
  );
}

function Section({ title, items, icon }: { title: string; items: string[]; icon: "orange" | "green" }) {
  if (!items.length) return null;
  return (
    <motion.section initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ duration: 0.4 }}>
      <h2 className="font-bold text-slate-900 uppercase tracking-wider text-xs mb-3">{title}</h2>
      <ul className="space-y-2.5">
        {items.map((it, i) => (
          <li key={i} className="flex items-start gap-2.5 text-sm text-slate-700">
            <Check className={["size-4 shrink-0 mt-0.5", icon === "orange" ? "text-[#FF6B00]" : "text-emerald-600"].join(" ")} />
            <span className="leading-relaxed">{it}</span>
          </li>
        ))}
      </ul>
    </motion.section>
  );
}

function JobDetailPage() {
  const result = Route.useLoaderData();
  const [applyOpen, setApplyOpen] = useState(false);
  const job = result.job;
  const navigate = useNavigate();
  const redirectSlug = result.redirectSlug;

  useEffect(() => {
    if (redirectSlug) void navigate({ to: "/careers/$slug", params: { slug: redirectSlug }, replace: true });
  }, [redirectSlug, navigate]);

  if (!job || result.status === "notfound") return <ClosedState />;
  if (result.status === "closed") return <ClosedState title={job.title} />;

  const chips: { icon: typeof MapPin; label: string }[] = [
    { icon: Briefcase, label: job.department },
    { icon: MapPin, label: job.location },
    { icon: Clock, label: job.jobType },
    { icon: Laptop, label: job.workMode },
    { icon: Users, label: `${job.openings} opening${job.openings === 1 ? "" : "s"}` },
    { icon: Clock, label: job.experience },
  ];
  if (job.salaryRange) chips.push({ icon: Wallet, label: job.salaryRange });
  if (job.deadline) chips.push({ icon: Calendar, label: `Apply by ${job.deadline}` });

  return (
    <main className="min-h-screen bg-[#FDFDFC] text-slate-900 overflow-x-clip pt-28 md:pt-32">
      <Nav />
      <article className="container-1280 max-w-4xl mx-auto py-10 md:py-14">
        <Link to="/careers" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-500 hover:text-slate-900">
          <ArrowLeft className="size-4" /> All open roles
        </Link>

        <motion.header initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-5">
          <h1 className="text-3xl sm:text-4xl font-extrabold text-[#1B2240] tracking-tight">{job.title}</h1>
          <div className="mt-4 flex flex-wrap gap-2">
            {chips.map((c, i) => (
              <span key={i} className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-semibold">
                <c.icon className="size-3.5 text-slate-400" /> {c.label}
              </span>
            ))}
          </div>
          <button type="button" onClick={() => setApplyOpen(true)} className="btn-primary mt-6 cursor-pointer">
            Apply Now <ArrowRight className="size-4" />
          </button>
        </motion.header>

        <div className="mt-10 space-y-8">
          <p className="text-base text-slate-700 leading-relaxed">{job.summary}</p>

          <motion.section initial={{ opacity: 0, y: 16 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }}>
            <h2 className="font-bold text-slate-900 uppercase tracking-wider text-xs mb-3">About the role</h2>
            <div className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{job.description}</div>
          </motion.section>

          <div className="grid md:grid-cols-2 gap-8">
            <Section title="Key responsibilities" items={job.responsibilities} icon="green" />
            <Section title="What we look for" items={job.requirements} icon="orange" />
          </div>

          {job.skills.length > 0 && (
            <section>
              <h2 className="font-bold text-slate-900 uppercase tracking-wider text-xs mb-3">Skills</h2>
              <div className="flex flex-wrap gap-2">
                {job.skills.map((s, i) => (
                  <span key={i} className="px-3 py-1 rounded-md bg-orange-50 text-[#CC4A00] text-xs font-semibold">{s}</span>
                ))}
              </div>
            </section>
          )}

          <Section title="Benefits" items={job.benefits} icon="green" />

          <div className="pt-6 border-t border-slate-200">
            <button type="button" onClick={() => setApplyOpen(true)} className="btn-primary cursor-pointer">
              Apply Now <ArrowRight className="size-4" />
            </button>
          </div>
        </div>
      </article>

      <ApplyJobModal
        open={applyOpen}
        onClose={() => setApplyOpen(false)}
        jobId={job.id}
        jobTitle={job.title}
        jobMeta={`${job.location} • ${job.jobType}`}
      />
      <Footer />
    </main>
  );
}
