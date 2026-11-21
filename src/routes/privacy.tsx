import { createFileRoute } from "@tanstack/react-router";
import { Nav, Footer } from "./index";
import { Shield, Lock, Eye, FileText, Mail, Phone, MapPin } from "lucide-react";

export const Route = createFileRoute("/privacy")({
  component: PrivacyPage,
});

function PrivacyPage() {
  const lastUpdated = "November 21, 2026";

  return (
    <div className="min-h-screen bg-[#F9F7F4] text-navy antialiased selection:bg-[#FF6B00] selection:text-white">
      <Nav />

      {/* Header */}
      <section className="relative pt-36 md:pt-44 pb-12 md:pb-16 bg-white border-b border-slate-200/80">
        <div className="container-1280 max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 text-[#CC2200] text-xs font-semibold uppercase tracking-[0.14em] mb-4">
            <Shield className="size-3.5" />
            <span>Legal & Compliance</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-navy tracking-tight">
            Privacy Policy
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
                At <strong>SAP DigiTech Solutions</strong> ("we", "our", or "us"), we are committed to safeguarding the privacy and confidential information of our clients, website visitors, and users. This Privacy Policy details the types of personal and organizational data we collect, how it is processed and protected, and your rights concerning your information.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <FileText className="size-5 text-[#FF6B00]" />
                1. Information We Collect
              </h2>
              <p>
                We may collect personal identification and business operational information in various ways, including:
              </p>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Contact Information:</strong> Name, professional email address, phone number, and physical office location.</li>
                <li><strong>Business & Technical Details:</strong> Company name, website URL, industry vertical, marketing budget, CRM preferences, and service requirements submitted via our inquiry forms.</li>
                <li><strong>Billing & Transactional Data:</strong> Payment transaction references, GST numbers, and invoicing addresses processed securely through RBI-compliant payment gateways (e.g., Razorpay). We do not store raw credit card numbers or banking passwords.</li>
                <li><strong>Usage & Device Analytics:</strong> IP address, browser type, device identifiers, referring URLs, pages visited, and interaction timestamps collected automatically via server logs and analytics cookies.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Lock className="size-5 text-[#FF6B00]" />
                2. How We Use Your Information
              </h2>
              <p>The information we collect is strictly utilized to:</p>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li>Deliver, configure, and optimize contracted digital marketing, web engineering, and AI automation solutions.</li>
                <li>Process payments, issue commercial invoices, and verify identity for account access.</li>
                <li>Provide prompt customer service, WhatsApp status alerts, and scheduled strategy updates.</li>
                <li>Comply with Indian statutory obligations, tax laws (GST), and audit guidelines.</li>
                <li>Protect against fraudulent transactions, unauthorized access, and cyber threats.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Eye className="size-5 text-[#FF6B00]" />
                3. Disclosure to Third Parties
              </h2>
              <p>
                We do not sell, trade, or rent client personal or business information to third-party marketing brokers. Data is shared exclusively with:
              </p>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Vetted Infrastructure Providers:</strong> Cloud hosting (e.g., Vercel, AWS), official Meta Cloud API partners, email transmission nodes, and payment processors under strict non-disclosure obligations.</li>
                <li><strong>Legal & Regulatory Authorities:</strong> Only when strictly mandated by applicable laws, court orders, or government regulations in India.</li>
              </ul>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy">
                4. Data Security & Storage
              </h2>
              <p>
                We employ modern technical and organizational safeguards, including SSL/TLS 256-bit encryption for all transmissions, hashed authentication credentials, role-based database permissions, and regular security audits. While no electronic transmission is 100% immune, we apply industry-standard defensive controls.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy">
                5. Data Retention & Your Rights
              </h2>
              <p>
                We retain client data only as long as necessary to fulfill contractual agreements and statutory compliance (such as financial records retention under Indian taxation laws). You have the right to request access to, correction of, or deletion of your personal data by contacting us.
              </p>
            </div>

            {/* Contact Box */}
            <div className="mt-8 p-6 rounded-2xl bg-[#F9F7F4] border border-slate-200 space-y-3">
              <h3 className="text-base font-bold text-navy">Contact Our Privacy Officer</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                If you have questions regarding this Privacy Policy or wish to exercise your rights, please reach out to us:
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
