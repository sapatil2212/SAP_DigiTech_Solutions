import { createFileRoute } from "@tanstack/react-router";
import { Nav, Footer } from "./index";
import { RotateCcw, HelpCircle, CheckCircle2, Clock, AlertTriangle, Mail, Phone, MapPin } from "lucide-react";

export const Route = createFileRoute("/refund")({
  component: RefundPage,
});

function RefundPage() {
  const lastUpdated = "November 21, 2026";

  return (
    <div className="min-h-screen bg-[#F9F7F4] text-navy antialiased selection:bg-[#FF6B00] selection:text-white">
      <Nav />

      {/* Header */}
      <section className="relative pt-36 md:pt-44 pb-12 md:pb-16 bg-white border-b border-slate-200/80">
        <div className="container-1280 max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 text-[#CC2200] text-xs font-semibold uppercase tracking-[0.14em] mb-4">
            <RotateCcw className="size-3.5" />
            <span>Fair Business Policy</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-navy tracking-tight">
            Refund & Cancellation Policy
          </h1>
          <p className="mt-3 text-xs sm:text-sm text-slate-500 font-normal">
            Last Updated: {lastUpdated} · SAP DigiTech Solutions
          </p>
        </div>
      </section>

      {/* Main Content */}
      <section className="py-12 md:py-20">
        <div className="container-1280 max-w-4xl">
          <div className="bg-white rounded-3xl p-6 sm:p-10 md:p-12 border border-slate-200/80 shadow-sm space-y-8 text-slate-700 leading-relaxed text-sm sm:text-base">
            <div>
              <p>
                At <strong>SAP DigiTech Solutions</strong>, we pride ourselves on transparency, customer satisfaction, and rigorous delivery standards. Because our business involves dedicated engineering hours, creative production, ad strategy deployment, and digital licenses, our refund and cancellation terms are outlined clearly below.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <CheckCircle2 className="size-5 text-[#FF6B00]" />
                1. Monthly Retainer & Marketing Services
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Cancellation Window:</strong> Clients may cancel their recurring monthly marketing retainers by providing a written notice at least <strong>15 days</strong> prior to the start of the next billing cycle via email to <code>sapdigitechsolutions@gmail.com</code>.</li>
                <li><strong>Mid-Cycle Cancellation:</strong> If cancellation is requested mid-cycle after work and ad management have commenced, fees for the ongoing active billing month are non-refundable, and services will continue until the end of that paid period.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Clock className="size-5 text-[#FF6B00]" />
                2. Custom Software & Web Development Projects
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Advance Mobilization Deposit:</strong> Upfront project kickoff deposits cover scoping, technical architecture, and resource allocation and are non-refundable once the discovery and sprint planning phases have commenced.</li>
                <li><strong>Milestone Sign-Offs:</strong> Once a project milestone (e.g., UI/UX approval, Alpha release, or Beta deployment) is formally reviewed and signed off by the client, payments allocated to that milestone are deemed earned and non-refundable.</li>
                <li><strong>Scope Changes:</strong> If a project is cancelled prior to completion, the client will only be invoiced for verifiable hours spent and approved completed milestones.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <AlertTriangle className="size-5 text-[#FF6B00]" />
                3. Digital Products & Software Licenses
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li>For downloadable software products, digital licenses, or SaaS tools (e.g. BriefVault, CareOS subscriptions), refunds are evaluated if a genuine technical failure is reported within <strong>7 days</strong> of purchase that our engineering support team cannot rectify.</li>
                <li>Refunds are not applicable for change of mind or incompatibilities arising from third-party hosting environments outside our documented system prerequisites.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <HelpCircle className="size-5 text-[#FF6B00]" />
                4. Refund Processing Timeline
              </h2>
              <p>
                Approved refunds will be processed within <strong>5 to 7 business days</strong> from the date of written refund confirmation. Refunds are automatically credited back to the original method of payment (bank account, UPI, credit card, or debit card) via our authorized payment gateway partners (Razorpay).
              </p>
            </div>

            {/* Contact Box */}
            <div className="mt-8 p-6 rounded-2xl bg-[#F9F7F4] border border-slate-200 space-y-3">
              <h3 className="text-base font-bold text-navy">Submit a Refund or Cancellation Request</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                Please include your invoice number, company name, and reason for cancellation to ensure expedited processing:
              </p>
              <div className="space-y-2 pt-2 text-xs sm:text-sm font-medium text-slate-800">
                <div className="flex items-center gap-2.5">
                  <Mail className="size-4 text-[#FF6B00]" />
                  <span>sapdigitechsolutions@gmail.com</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <Phone className="size-4 text-[#FF6B00]" />
                  <span>+91 77458 68073</span>
                </div>
                <div className="flex items-center gap-2.5">
                  <MapPin className="size-4 text-[#FF6B00]" />
                  <span>Pune · Nashik · Mumbai, Maharashtra, India</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <Footer />
    </div>
  );
}
