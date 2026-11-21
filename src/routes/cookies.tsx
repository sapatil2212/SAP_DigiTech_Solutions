import { createFileRoute } from "@tanstack/react-router";
import { Nav, Footer } from "./index";
import { Cookie, Settings, CheckCircle2, Shield, Eye, Mail, Phone, MapPin } from "lucide-react";

export const Route = createFileRoute("/cookies")({
  component: CookiePolicyPage,
});

function CookiePolicyPage() {
  const lastUpdated = "November 21, 2026";

  return (
    <div className="min-h-screen bg-[#F9F7F4] text-navy antialiased selection:bg-[#FF6B00] selection:text-white">
      <Nav />

      {/* Header */}
      <section className="relative pt-36 md:pt-44 pb-12 md:pb-16 bg-white border-b border-slate-200/80">
        <div className="container-1280 max-w-4xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FF6B00]/10 border border-[#FF6B00]/20 text-[#CC2200] text-xs font-semibold uppercase tracking-[0.14em] mb-4">
            <Cookie className="size-3.5" />
            <span>Transparency & Control</span>
          </div>
          <h1 className="text-3xl sm:text-4xl md:text-5xl font-extrabold text-navy tracking-tight">
            Cookie Policy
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
                This Cookie Policy explains how <strong>SAP DigiTech Solutions</strong> ("we", "us", or "our") uses cookies and similar tracking technologies when you visit our website (<code>sapdigitechsolutions.in</code>) or engage with our online products and portals.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Cookie className="size-5 text-[#FF6B00]" />
                1. What Are Cookies?
              </h2>
              <p>
                Cookies are small text files placed on your computer, smartphone, or tablet when you browse the web. They are widely used to make websites function efficiently, remember your preferences, provide seamless navigation, and deliver aggregated reporting on visitor usage.
              </p>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Eye className="size-5 text-[#FF6B00]" />
                2. Categories of Cookies We Use
              </h2>
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-[#F9F7F4] border border-slate-200">
                  <h3 className="font-bold text-navy text-sm sm:text-base">A. Strictly Necessary Cookies</h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600">
                    Essential for the core operation of our website, including session authentication, CSRF security tokens, and routing navigation. These cookies cannot be switched off in our systems.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#F9F7F4] border border-slate-200">
                  <h3 className="font-bold text-navy text-sm sm:text-base">B. Performance & Analytics Cookies</h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600">
                    Help us understand how visitors interact with our pages by gathering anonymous metrics on page load times, bounce rates, and popular content. We use these insights to continuously optimize website speed and usability.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-[#F9F7F4] border border-slate-200">
                  <h3 className="font-bold text-navy text-sm sm:text-base">C. Marketing & Retargeting Cookies</h3>
                  <p className="mt-1 text-xs sm:text-sm text-slate-600">
                    Deployed with your consent through third-party advertising partners (such as Meta Pixel and Google Ads tags). These allow us to serve relevant educational content and service offerings to visitors who have shown interest in our digital growth solutions.
                  </p>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <h2 className="text-xl sm:text-2xl font-bold text-navy flex items-center gap-2.5">
                <Settings className="size-5 text-[#FF6B00]" />
                3. Managing & Disabling Cookies
              </h2>
              <p>
                You have the right to accept or decline cookies. Most web browsers automatically accept cookies by default, but you can modify your browser settings to refuse cookies or alert you when a cookie is being set.
              </p>
              <ul className="list-disc pl-6 space-y-1.5 text-slate-600 text-sm">
                <li><strong>Google Chrome:</strong> Settings &gt; Privacy and Security &gt; Third-party cookies.</li>
                <li><strong>Mozilla Firefox:</strong> Settings &gt; Privacy &amp; Security &gt; Cookies and Site Data.</li>
                <li><strong>Apple Safari:</strong> Preferences &gt; Privacy &gt; Prevent cross-site tracking.</li>
                <li><strong>Microsoft Edge:</strong> Settings &gt; Cookies and site permissions.</li>
              </ul>
              <p className="text-xs sm:text-sm text-slate-500 italic mt-2">
                Note: Disabling strictly necessary cookies may impact the proper functionality and responsiveness of certain interactive tools or client portals.
              </p>
            </div>

            {/* Contact Box */}
            <div className="mt-8 p-6 rounded-2xl bg-[#F9F7F4] border border-slate-200 space-y-3">
              <h3 className="text-base font-bold text-navy">Cookie Questions & Privacy Support</h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                If you have any questions regarding our use of cookies or tracking technologies, please contact:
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
