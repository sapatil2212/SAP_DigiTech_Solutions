import { createFileRoute } from "@tanstack/react-router";
import { Nav, Footer } from "./index";
import { Truck, CheckCircle2, CloudDownload, Clock, ShieldCheck, Mail, Phone, MapPin } from "lucide-react";

export const Route = createFileRoute("/shipping")({
  component: ShippingPage,
});

function ShippingPage() {
  const lastUpdated = "November 21, 2026";

  return (
    <div className="min-h-screen bg-[#F9F7F4] text-navy antialiased selection:bg-[#FF6B00] selection:text-white">
      <Nav />

      {/* Header */}
      <section className="relative pt-36 md:pt-44 pb-12 md:pb-16 bg-white border-b border-slate-200/80">
        <div className="container-1280 max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 text-[#CC2200] text-xs font-semibold uppercase tracking-[0.14em] mb-4">
            <Truck className="size-3.5" />
            <span>Digital Delivery</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-navy tracking-tight">
            Shipping & Delivery Policy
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
                <strong>SAP DigiTech Solutions</strong> specializes exclusively in digital services, software development, AI automations, and electronic software licenses. We do not manufacture or ship physical goods. All deliverables, software packages, access credentials, and reports are provided through secure digital channels.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <CloudDownload className="size-5 text-[#FF6B00]" />
                1. Mode of Delivery
              </h2>
              <p>
                All digital purchases and deliverables are fulfilled electronically through one or more of the following:
              </p>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Instant Digital Links:</strong> Download tokens and secure repository access delivered upon completed payment confirmation.</li>
                <li><strong>Email Confirmation:</strong> License keys, onboarding guides, and commercial GST invoices dispatched directly to the buyer's registered email address.</li>
                <li><strong>Cloud Deployment:</strong> Direct deployment to client-controlled cloud infrastructure (AWS, Vercel, Meta Cloud API, VPS).</li>
                <li><strong>Client Collaboration Portal:</strong> Ongoing marketing analytics, creative ad previews, and reports shared through live collaborative dashboards.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Clock className="size-5 text-[#FF6B00]" />
                2. Fulfillment Timelines
              </h2>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Pre-built Digital Software / Licenses:</strong> Dispatched instantly or within <strong>24 hours</strong> of successful transaction processing.</li>
                <li><strong>Marketing Strategy & Campaign Launch:</strong> Initial audit, creative review, and campaign setup are typically completed and launched within <strong>5 to 7 business days</strong> following receipt of required client assets and ad account authorizations.</li>
                <li><strong>Custom Web & Mobile Development:</strong> Delivered in phased milestones adhering to the timeline agreed upon in the signed project Statement of Work (SOW).</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <ShieldCheck className="size-5 text-[#FF6B00]" />
                3. Shipping & Delivery Charges
              </h2>
              <p>
                Since all deliverables are provisioned online and transferred electronically, there are <strong>zero shipping, courier, or packaging fees</strong> applicable to our products and services.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <CheckCircle2 className="size-5 text-[#FF6B00]" />
                4. Delivery Support & Troubleshooting
              </h2>
              <p>
                If you have not received your digital download link, login credentials, or campaign onboarding invite within the estimated delivery window, please check your spam/promotions folder or contact our support desk immediately. We will reissue your credentials promptly.
              </p>
            </div>

            {/* Contact Box */}
            <div className="mt-8 p-6 rounded-2xl bg-[#F9F7F4] border border-slate-200 space-y-3">
              <h3 className="text-base font-bold text-navy">Fulfillment Desk</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                For prompt delivery assistance or access verification, please get in touch:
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
