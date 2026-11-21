import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Nav, Footer } from "./index";
import { motion } from "motion/react";
import {
  Check,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  Zap,
  HelpCircle,
  PhoneCall,
  Rocket,
  Layers,
  Crown,
} from "lucide-react";

export const Route = createFileRoute("/pricing")({
  component: PricingPage,
});

function PricingPage() {
  const [billingCycle, setBillingCycle] = useState<"monthly" | "quarterly">("monthly");

  const servicePlans = [
    {
      name: "Growth Starter",
      tagline: "Essential infrastructure for emerging brands seeking predictable leads.",
      priceMonthly: "₹24,999",
      priceQuarterly: "₹64,999",
      popular: false,
      icon: Zap,
      badge: "Fast Track",
      features: [
        "Meta & Google Ad campaign management",
        "Targeted audience segmentation & pixel setup",
        "Lead capture funnel & landing page optimization",
        "Automated WhatsApp lead instant response bot",
        "Weekly performance report & ROAS tracking",
        "Standard email & chat support",
      ],
      ctaText: "Get Started",
      ctaLink: "/contact?plan=growth-starter",
    },
    {
      name: "Scale Accelerator",
      tagline: "Full-stack marketing & AI automations engineered to compound revenue.",
      priceMonthly: "₹49,999",
      priceQuarterly: "₹1,29,999",
      popular: true,
      icon: Rocket,
      badge: "Most Popular",
      features: [
        "Omnichannel ad management (Meta, Google, LinkedIn)",
        "Advanced conversational AI WhatsApp agent",
        "Custom high-converting sales funnel with CRM integration",
        "Automated lead qualification & instant sales notification",
        "Creative design & short-form video ad production",
        "Dynamic retargeting & lookalike audience scaling",
        "Dedicated account strategist & bi-weekly sync calls",
        "Priority 24/7 technical support",
      ],
      ctaText: "Accelerate Growth",
      ctaLink: "/contact?plan=scale-accelerator",
    },
    {
      name: "Enterprise Domination",
      tagline: "Bespoke digital architecture, tailored AI workflows & dedicated engineering.",
      priceMonthly: "Custom",
      priceQuarterly: "Custom",
      popular: false,
      icon: Crown,
      badge: "Bespoke",
      features: [
        "Full-funnel digital dominance strategy",
        "Custom vertical SaaS / ERP integration (e.g. CareOS / CRM)",
        "Multi-agent AI workflow automation & custom LLM pipelines",
        "High-volume ad budget scaling with daily optimization",
        "Dedicated full-stack engineering & creative squad",
        "Custom telemetry, attribution dashboards & live reporting",
        "Executive strategy sessions & SLA guarantees",
      ],
      ctaText: "Contact Leadership",
      ctaLink: "/contact?plan=enterprise",
    },
  ];

  const faqs = [
    {
      q: "How soon do we see results after starting?",
      a: "Our growth systems are deployed within 7 business days. Most clients begin seeing qualified leads and conversion rate improvements within the first 14 days of ad flight and automation go-live.",
    },
    {
      q: "Are ad budgets included in the pricing?",
      a: "No, ad spends are billed directly to your own Meta or Google Ads accounts for 100% transparency. Our fee covers strategy, end-to-end management, creative development, automation setup, and continuous optimization.",
    },
    {
      q: "Can I customize a package for my specific industry?",
      a: "Yes. We offer specialized vertical solutions for Healthcare, Real Estate, E-Commerce, Hospitality, and SaaS. Contact us for a tailored proposal calibrated to your business model.",
    },
    {
      q: "What are your payment terms?",
      a: "Retainer services are billed in advance on a monthly or quarterly basis via Razorpay, UPI, Net Banking, or Credit Card. Project-based software development follows milestone-based invoicing.",
    },
  ];

  return (
    <div className="min-h-screen bg-[#F9F7F4] text-navy antialiased selection:bg-[#FF6B00] selection:text-white">
      <Nav />

      {/* Hero Section */}
      <section className="relative pt-36 md:pt-44 pb-16 md:pb-24 overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-[#FFF5EF]/70 via-[#F9F7F4] to-[#F9F7F4] pointer-events-none" />

        <div className="container-1280 relative z-10 text-center">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 text-[#CC2200] text-xs font-semibold uppercase tracking-[0.14em] mb-6"
          >
            <Sparkles className="size-3.5" />
            <span>Predictable Investment · Compounding Returns</span>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.1 }}
            className="text-4xl sm:text-5xl md:text-6xl font-extrabold text-navy tracking-tight leading-[1.08] max-w-4xl mx-auto"
          >
            Transparent Pricing Built for{" "}
            <span className="gradient-text">Scalable Impact.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, delay: 0.2 }}
            className="mt-5 text-slate-600 text-sm sm:text-lg leading-relaxed max-w-2xl mx-auto font-normal"
          >
            No hidden fees or vanity metrics. Choose a plan tailored to your stage of growth or partner with us for bespoke enterprise execution.
          </motion.p>

          {/* Billing Cycle Toggle */}
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.3 }}
            className="mt-8 inline-flex items-center gap-1.5 p-1 bg-white rounded-full border border-slate-200/80 shadow-sm"
          >
            <button
              onClick={() => setBillingCycle("monthly")}
              className={`px-5 py-2 rounded-full text-xs font-semibold transition-all ${
                billingCycle === "monthly"
                  ? "bg-navy text-white shadow-sm"
                  : "text-slate-600 hover:text-navy"
              }`}
            >
              Monthly Billing
            </button>
            <button
              onClick={() => setBillingCycle("quarterly")}
              className={`px-5 py-2 rounded-full text-xs font-semibold transition-all flex items-center gap-1.5 ${
                billingCycle === "quarterly"
                  ? "bg-navy text-white shadow-sm"
                  : "text-slate-600 hover:text-navy"
              }`}
            >
              Quarterly Billing
              <span className="px-2 py-0.5 rounded-full text-[0.65rem] bg-[#FF6B00] text-white font-bold">
                Save 15%
              </span>
            </button>
          </motion.div>
        </div>
      </section>

      {/* Pricing Cards Grid */}
      <section className="pb-20 md:pb-28">
        <div className="container-1280">
          <div className="grid md:grid-cols-3 gap-6 lg:gap-8 items-stretch">
            {servicePlans.map((plan, i) => {
              const Icon = plan.icon;
              const price = billingCycle === "monthly" ? plan.priceMonthly : plan.priceQuarterly;

              return (
                <motion.div
                  key={plan.name}
                  initial={{ opacity: 0, y: 24 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: "-10% 0px" }}
                  transition={{ duration: 0.6, delay: i * 0.1 }}
                  whileHover={{ y: -6, transition: { duration: 0.3 } }}
                  className={`relative flex flex-col rounded-3xl p-6 sm:p-8 bg-white border transition-all duration-300 ${
                    plan.popular
                      ? "border-[#FF6B00] shadow-[0_20px_50px_rgba(255,107,0,0.12)] ring-2 ring-[#FF6B00]/20"
                      : "border-slate-200 hover:border-slate-300 shadow-sm"
                  }`}
                >
                  {plan.popular && (
                    <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 px-4 py-1 rounded-full bg-gradient-to-r from-[#FF6B00] to-[#CC2200] text-white text-[0.68rem] font-bold uppercase tracking-wider shadow-sm">
                      {plan.badge}
                    </div>
                  )}

                  <div className="flex items-center justify-between mb-4">
                    <div className="size-11 rounded-2xl bg-slate-50 border border-slate-100 grid place-items-center text-navy">
                      <Icon className="size-5 text-[#FF6B00]" />
                    </div>
                    {!plan.popular && (
                      <span className="text-[0.68rem] font-bold uppercase tracking-wider text-slate-500 bg-slate-100 px-3 py-1 rounded-full">
                        {plan.badge}
                      </span>
                    )}
                  </div>

                  <h3 className="text-xl font-bold text-navy">{plan.name}</h3>
                  <p className="mt-2 text-xs sm:text-sm text-slate-600 font-normal leading-relaxed min-h-[2.5rem]">
                    {plan.tagline}
                  </p>

                  <div className="mt-6 mb-6 pt-6 border-t border-slate-100">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-3xl sm:text-4xl font-extrabold text-navy tracking-tight">
                        {price}
                      </span>
                      {price !== "Custom" && (
                        <span className="text-xs text-slate-500 font-medium">
                          / {billingCycle === "monthly" ? "month" : "quarter"}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Feature list */}
                  <ul className="space-y-3 mb-8 flex-1">
                    {plan.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700">
                        <Check className="size-4 text-[#FF6B00] shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>

                  <a
                    href={plan.ctaLink}
                    className={`w-full py-3 px-5 rounded-full text-center text-xs sm:text-sm font-semibold transition-all flex items-center justify-center gap-2 ${
                      plan.popular
                        ? "btn-primary text-white"
                        : "bg-navy text-white hover:bg-navy/90"
                    }`}
                  >
                    <span>{plan.ctaText}</span>
                    <ArrowRight className="size-4" />
                  </a>
                </motion.div>
              );
            })}
          </div>

          {/* Custom Solutions Banner */}
          <div className="mt-12 p-8 rounded-3xl bg-gradient-to-r from-navy via-[#20294C] to-navy text-white flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="space-y-2 text-center md:text-left">
              <span className="text-[0.68rem] uppercase tracking-[0.18em] text-[#FF6B00] font-bold">
                Specialized Requirements
              </span>
              <h3 className="text-xl sm:text-2xl font-bold tracking-tight">
                Need bespoke software or multi-vertical SaaS deployment?
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 max-w-xl font-normal leading-relaxed">
                We engineer turnkey platforms, hospital ERPs, CRM automations, and custom mobile apps tailored precisely to your operational workflow.
              </p>
            </div>
            <a
              href="/contact"
              className="px-6 py-3 rounded-full bg-white text-navy hover:bg-slate-100 font-semibold text-xs sm:text-sm transition-all shrink-0 flex items-center gap-2"
            >
              <PhoneCall className="size-4 text-[#FF6B00]" />
              <span>Book Architecture Call</span>
            </a>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section className="py-16 md:py-24 bg-white border-t border-slate-200/80">
        <div className="container-1280 max-w-4xl">
          <div className="text-center mb-12">
            <span className="text-xs sm:text-sm font-semibold uppercase tracking-[0.16em] text-[#FF6B00]">
              Clarity & Transparency
            </span>
            <h2 className="mt-3 text-3xl sm:text-4xl font-extrabold text-navy tracking-tight">
              Frequently Asked Questions
            </h2>
          </div>

          <div className="space-y-4">
            {faqs.map((f, i) => (
              <div
                key={i}
                className="p-5 sm:p-6 rounded-2xl bg-[#F9F7F4] border border-slate-200/70"
              >
                <div className="flex items-start gap-3">
                  <HelpCircle className="size-5 text-[#FF6B00] shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-base font-bold text-navy">{f.q}</h4>
                    <p className="mt-2 text-xs sm:text-sm text-slate-600 leading-relaxed font-normal">
                      {f.a}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
