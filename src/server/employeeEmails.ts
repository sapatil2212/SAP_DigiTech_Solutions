import { getEnvVar } from "./emailService";
import {
  BRAND,
  FONT,
  button,
  createTransport,
  escapeHtml,
  headerSafe,
  isValidEmail,
  layout,
  logoAttachment,
  rowsHtml,
  siteOrigin,
  type Row,
} from "./careersEmails";
import type { PublicEmployee } from "../lib/employeeSchemas";

// Employee portal emails. Same visual style as the careers emails (flat, faint header/footer).
// Sending is best-effort: callers must never block or fail a request because of email.

let warnedNoSmtp = false;

const p = (html: string) =>
  `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:14px;line-height:1.6;color:#1F2328;">${html}</p>`;

function footer(contact: string): string {
  return `${escapeHtml(BRAND)}<br/>${contact ? `Questions? Write to <a href="mailto:${escapeHtml(contact)}" style="color:#8A8F98;">${escapeHtml(contact)}</a>.<br/>` : ""}This is an automated message from the employee portal.`;
}

export function buildWelcomeEmail(emp: PublicEmployee, origin: string, contact: string) {
  const link = `${origin}/onboarding`;
  const subject = `Welcome to ${BRAND}: complete your onboarding`;
  const html = layout({
    title: subject,
    badge: "Employee onboarding",
    bodyHtml:
      p(`Hi ${escapeHtml(emp.fullName.split(" ")[0])},`) +
      p(`Your employee portal account has been created. Your employee ID is <strong>${escapeHtml(emp.employeeCode)}</strong>.`) +
      p("Please complete the onboarding checklist so HR and IT can prepare your workspace before your start date. It takes about 10 minutes and your progress is saved at every step.") +
      button(link, "Continue onboarding"),
    footerHtml: footer(contact),
  });
  const text = `Hi ${emp.fullName},\n\nYour employee portal account has been created. Employee ID: ${emp.employeeCode}.\nComplete your onboarding: ${link}\n\n${BRAND}`;
  return { subject, html, text };
}

export function buildSubmittedEmail(emp: PublicEmployee, origin: string, contact: string) {
  const subject = `Onboarding submitted: ${emp.employeeCode}`;
  const html = layout({
    title: subject,
    badge: "Employee onboarding",
    bodyHtml:
      p(`Hi ${escapeHtml(emp.fullName.split(" ")[0])},`) +
      p("Thank you. Your onboarding details and policy acceptances have been submitted.") +
      p("What happens next:") +
      `<ol style="margin:0 0 14px 18px;padding:0;font-family:${FONT};font-size:14px;line-height:1.7;color:#1F2328;">
<li>HR reviews your details.</li>
<li>IT prepares your accounts, device and tool access.</li>
<li>You receive your first-day schedule and reporting manager details.</li>
</ol>` +
      button(`${origin}/onboarding`, "View your onboarding status"),
    footerHtml: footer(contact),
  });
  const text = `Hi ${emp.fullName},\n\nYour onboarding has been submitted. HR will review it, IT will prepare your workspace, and you will receive your first-day details.\n\n${BRAND}`;
  return { subject, html, text };
}

export function buildHrNotificationEmail(emp: PublicEmployee, origin: string) {
  const d = emp.onboardingData;
  const rows: Row[] = [
    ["Employee ID", emp.employeeCode],
    ["Name", emp.fullName],
    ["Email", emp.email, `mailto:${emp.email}`],
    ["Phone", emp.phone],
    ["Department", emp.department],
    ["Job title", emp.designation],
    ["Device", d.itSetup ? `${d.itSetup.deviceRequirement} / ${d.itSetup.operatingSystem}` : ""],
    ["Software access", d.itSetup?.softwareAccess.join(", ")],
    ["Qualification", d.professional?.highestQualification],
    ["Experience (years)", d.professional ? String(d.professional.totalExperienceYears) : ""],
    ["Emergency contact", d.emergency ? `${d.emergency.contactName} (${d.emergency.relationship}) ${d.emergency.contactPhone}` : ""],
    ["Policies signed by", d.policies?.signatureName],
  ];
  const subject = `Onboarding submitted: ${emp.fullName} (${emp.employeeCode})`;
  const html = layout({
    title: subject,
    badge: "HR notification",
    bodyHtml:
      p(`<strong>${escapeHtml(emp.fullName)}</strong> has completed the onboarding form.`) +
      `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:0 0 14px 0;">${rowsHtml(rows)}</table>` +
      p(`Review IT requests and prepare the workspace. Portal: <a href="${escapeHtml(origin)}" style="color:#FF6B00;">${escapeHtml(origin)}</a>`),
    footerHtml: footer(""),
  });
  const text = rows
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`)
    .join("\n");
  return { subject, html, text: `${emp.fullName} completed onboarding.\n\n${text}` };
}

type Kind = "welcome" | "submitted";

export async function sendEmployeeEmails(kind: Kind, emp: PublicEmployee, requestOrigin: string): Promise<void> {
  const user = getEnvVar("SMTP_USER");
  const pass = getEnvVar("SMTP_PASS");
  if (!user || !pass) {
    if (!warnedNoSmtp) {
      warnedNoSmtp = true;
      console.warn("Employee emails skipped: SMTP is not configured");
    }
    return;
  }
  try {
    const origin = siteOrigin(requestOrigin);
    const hr = headerSafe(getEnvVar("HR_NOTIFY_EMAIL") || getEnvVar("CAREERS_NOTIFY_EMAIL") || getEnvVar("ADMIN_EMAIL") || getEnvVar("SUPER_ADMIN_EMAIL"));
    const contact = isValidEmail(hr) ? hr : "";
    const transporter = createTransport(user, pass);
    const logo = logoAttachment();
    const from = `"${BRAND} HR" <${headerSafe(user)}>`;
    const to = headerSafe(emp.email);
    const jobs: Array<Promise<unknown>> = [];

    const m = kind === "welcome" ? buildWelcomeEmail(emp, origin, contact) : buildSubmittedEmail(emp, origin, contact);
    if (isValidEmail(to)) {
      jobs.push(
        transporter.sendMail({ from, to, ...(contact ? { replyTo: contact } : {}), subject: m.subject, html: m.html, text: m.text, attachments: logo }),
      );
    }
    if (kind === "submitted" && contact) {
      const a = buildHrNotificationEmail(emp, origin);
      jobs.push(transporter.sendMail({ from, to: contact, replyTo: to, subject: a.subject, html: a.html, text: a.text, attachments: logo }));
    }
    const results = await Promise.allSettled(jobs);
    for (const r of results) {
      if (r.status === "rejected") console.error("Employee email failed:", r.reason instanceof Error ? r.reason.message : "unknown error");
    }
  } catch (e) {
    console.error("Employee emails failed:", e instanceof Error ? e.message : "unknown error");
  }
}
