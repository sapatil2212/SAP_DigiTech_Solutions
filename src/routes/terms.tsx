import { createFileRoute } from "@tanstack/react-router";
import { Nav, Footer } from "./index";
import { FileText, CheckCircle2, AlertCircle, Scale, ShieldAlert, Mail, Phone, MapPin } from "lucide-react";

export const Route = createFileRoute("/terms")({
  component: TermsPage,
});

function TermsPage() {
  const lastUpdated = "November 21, 2026";

  return (
    <div className="min-h-screen bg-[#F9F7F4] text-navy antialiased selection:bg-[#FF6B00] selection:text-white">
      <Nav />

      {/* Header */}
      <section className="relative pt-36 md:pt-44 pb-12 md:pb-16 bg-white border-b border-slate-200/80">
        <div className="container-1280 max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 text-[#CC2200] text-xs font-semibold uppercase tracking-[0.14em] mb-4">
            <Scale className="size-3.5" />
            <span>Service Agreement</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-navy tracking-tight">
            Terms & Conditions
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
                Welcome to <strong>SAP DigiTech Solutions</strong>. By accessing our website (<code>sapdigitechsolutions.in</code>), engaging our services, or purchasing digital software products/licenses, you acknowledge that you have read, understood, and agreed to be bound by the following Terms and Conditions.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <CheckCircle2 className="size-5 text-[#FF6B00]" />
                1. Scope of Services
              </h2>
              <p>
                SAP DigiTech Solutions specializes in performance marketing, AI workflow automation, custom web and mobile software development, vertical SaaS applications, and digital branding. All projects are executed based on the deliverables, specifications, and timelines outlined in your written service order or Statement of Work (SOW).
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <FileText className="size-5 text-[#FF6B00]" />
                2. Client Responsibilities & Ad Spend
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Access & Collaboration:</strong> The client agrees to provide necessary access (e.g., ad accounts, DNS, brand assets, product catalog) in a timely manner.</li>
                <li><strong>Ad Spend Responsibility:</strong> Media spends on third-party platforms (Meta Ads, Google Ads, LinkedIn Ads, WhatsApp Business API messaging fees) are billed directly to the client's account and are independent of our management fees.</li>
                <li><strong>Accuracy of Content:</strong> The client warrants that all copy, claims, certifications, and trademarks provided to us are accurate, lawful, and owned or licensed by the client.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Scale className="size-5 text-[#FF6B00]" />
                3. Intellectual Property Rights
              </h2>
              <p>
                Upon full settlement of all invoiced fees, all custom creative deliverables, custom code written specifically for the client, and final design assets become the property of the client. SAP DigiTech Solutions retains ownership of proprietary pre-existing software engines, internal workflow templates, automation scripts, and foundational components utilized to build the solution.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <AlertCircle className="size-5 text-[#FF6B00]" />
                4. Invoicing, Payments & Taxes
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li>All recurring retainer fees are payable in advance of the service period.</li>
                <li>Project milestones are billed in accordance with the signed SOW and must be settled within the specified due dates.</li>
                <li>Prices are exclusive of applicable Indian Goods and Services Tax (GST), which will be charged as per prevailing government rates.</li>
                <li>In the event of overdue invoices, SAP DigiTech Solutions reserves the right to pause campaign execution or withhold system deployment until accounts are brought current.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <ShieldAlert className="size-5 text-[#FF6B00]" />
                5. Limitation of Liability
              </h2>
              <p>
                While we employ best-in-class performance methodologies and software engineering practices, digital marketing outcomes depend on third-party platform algorithms, macroeconomic market conditions, and client sales team follow-up speeds. SAP DigiTech Solutions shall not be liable for any indirect, incidental, or consequential damages resulting from platform policy changes, account bans instituted by third parties (such as Meta or Google), or third-party service downtime. In all cases, our maximum aggregate liability shall not exceed the total fees paid by the client to us in the preceding three (3) months.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy">
                6. Governing Law & Dispute Resolution
              </h2>
              <p>
                These Terms and Conditions shall be governed by and construed in accordance with the laws of the Republic of India. Any disputes arising out of or in connection with these terms shall be subject to the exclusive jurisdiction of the competent courts in <strong>Pune, Maharashtra, India</strong>.
              </p>
            </div>

            {/* Contact Box */}
            <div className="mt-8 p-6 rounded-2xl bg-[#F9F7F4] border border-slate-200 space-y-3">
              <h3 className="text-base font-bold text-navy">Questions Regarding Terms?</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                For commercial agreements, vendor compliance, or legal clarifications, contact:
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
