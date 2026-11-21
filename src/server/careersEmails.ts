import nodemailer from "nodemailer";
import { existsSync, readFileSync, statSync } from "fs";
import { resolve } from "path";
import { getEnvVar } from "./emailService";
import { cvPath, type Application, type Job } from "./careersStore";

const MAX_ATTACH_BYTES = 5 * 1024 * 1024;
export const BRAND = "SAP DigiTech Solutions";
export const ORANGE = "#FF6B00";
export const FONT = "'Roboto', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif";

export const escapeHtml = (v: unknown): string =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/** Strip CR/LF and control characters for use in headers. */
export const headerSafe = (v: unknown): string =>
  String(v ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ")
    .trim();

const EMAIL_RE = /^[^\s@<>"',;:()\[\]\\]+@[^\s@<>"',;:()\[\]\\]+\.[^\s@<>"',;:()\[\]\\]+$/;
export const isValidEmail = (v: string): boolean => v.length <= 254 && EMAIL_RE.test(v);

/** Only http(s) URLs are allowed to become links. */
function safeHttpUrl(v: string | undefined): string | null {
  if (!v) return null;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : `https://${v}`);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function formatIst(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  })} IST`;
}

export function siteOrigin(requestOrigin: string): string {
  const configured = getEnvVar("SITE_URL") || getEnvVar("PUBLIC_SITE_URL") || getEnvVar("APP_URL");
  const base = safeHttpUrl(configured) || requestOrigin;
  return base.replace(/\/+$/, "");
}

export function createTransport(user: string, pass: string) {
  const port = parseInt(getEnvVar("SMTP_PORT", "587"), 10);
  return nodemailer.createTransport({
    host: getEnvVar("SMTP_HOST", "smtp.gmail.com"),
    port,
    secure: port === 465,
    auth: { user, pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
}

export type Row = [label: string, value: string | undefined, href?: string | null];

export function rowsHtml(rows: Row[]): string {
  return rows
    .filter(([, v]) => v && v.trim())
    .map(([label, value, href]) => {
      const v = escapeHtml(value);
      const cell = href ? `<a href="${escapeHtml(href)}" style="color:${ORANGE};text-decoration:none;">${v}</a>` : v;
      return `<tr>
<td style="padding:8px 0;font-family:${FONT};font-size:12px;color:#8A8F98;width:38%;vertical-align:top;border-bottom:1px solid #EEEEEE;">${escapeHtml(label)}</td>
<td style="padding:8px 0;font-family:${FONT};font-size:14px;color:#1F2328;vertical-align:top;border-bottom:1px solid #EEEEEE;word-break:break-word;">${cell}</td>
</tr>`;
    })
    .join("\n");
}

function rowsText(rows: Row[]): string {
  return rows
    .filter(([, v]) => v && v.trim())
    .map(([l, v]) => `${l}: ${headerSafe(v)}`)
    .join("\n");
}

export function layout(opts: { title: string; badge: string; bodyHtml: string; footerHtml: string }): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(opts.title)}</title>
<link href="https://fonts.googleapis.com/css2?family=Roboto:wght@300;400;500;700&display=swap" rel="stylesheet">
</head>
<body style="margin:0;padding:0;background-color:#ffffff;font-family:${FONT};color:#1F2328;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#ffffff;">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#ffffff;border-top:2px solid ${ORANGE};">
<tr><td style="padding:16px 28px;background-color:#FAFAF8;border-bottom:1px solid #EEEEEE;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>
<td align="left" style="vertical-align:middle;"><img src="cid:sap_logo" alt="${BRAND}" height="26" style="height:26px;width:auto;display:block;border:0;" /></td>
<td align="right" style="vertical-align:middle;font-family:${FONT};font-size:12px;color:#8A8F98;">${escapeHtml(opts.badge)}</td>
</tr></table>
</td></tr>
<tr><td style="padding:28px;background-color:#ffffff;">${opts.bodyHtml}</td></tr>
<tr><td style="padding:16px 28px;background-color:#FAFAF8;border-top:1px solid #EEEEEE;text-align:left;font-family:${FONT};font-size:12px;line-height:1.6;color:#8A8F98;">${opts.footerHtml}</td></tr>
</table>
</td></tr>
</table></body>
</html>`;
}

export function button(href: string, label: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:6px 0 4px 0;"><tr><td style="background-color:${ORANGE};">
<a href="${escapeHtml(href)}" target="_blank" style="display:inline-block;padding:10px 20px;font-family:${FONT};font-size:14px;font-weight:500;color:#ffffff;text-decoration:none;">${escapeHtml(label)}</a>
</td></tr></table>`;
}

export function logoAttachment() {
  const logoPath = resolve(process.cwd(), "public/logo/sap_logo.png");
  return existsSync(logoPath) ? [{ filename: "sap_logo.png", path: logoPath, cid: "sap_logo" }] : [];
}

function applicantRows(app: Application): Row[] {
  const linkedin = safeHttpUrl(app.linkedin);
  return [
    ["Full name", app.fullName],
    ["Email", app.email],
    ["Phone", app.phone],
    ["Current location", app.currentLocation],
    ["Total experience", app.totalExperience],
    ["Current role / company", app.currentCompanyRole],
    ["Notice period", app.noticePeriod],
    ["Current CTC", app.currentCtc],
    ["Expected CTC", app.expectedCtc],
    ["LinkedIn / portfolio", app.linkedin, linkedin],
    ["CV file", app.cv.originalName],
  ];
}

export function buildApplicantEmail(app: Application, job: Job, origin: string, contactEmail: string) {
  const jobUrl = `${origin}/careers/${encodeURIComponent(job.slug)}`;
  const submitted = formatIst(app.createdAt);
  const rows: Row[] = [
    ...applicantRows(app),
    ["Submitted", submitted],
    ["Reference ID", app.id],
  ];
  const first = headerSafe(app.fullName).split(/\s+/)[0] || "there";
  const body = `
<h1 style="font-family:${FONT};font-size:20px;font-weight:500;color:#1F2328;margin:0 0 12px 0;">Thank you for applying, ${escapeHtml(first)}!</h1>
<p style="font-family:${FONT};font-size:14px;line-height:1.6;color:#4A4F57;margin:0 0 18px 0;">We have received your application for <strong style="color:#1F2328;">${escapeHtml(app.jobTitle)}</strong> at ${BRAND}. A copy of what you submitted is below for your records.</p>
${button(jobUrl, "View job listing")}
<h2 style="font-family:${FONT};font-size:12px;font-weight:500;color:#8A8F98;text-transform:uppercase;letter-spacing:0.6px;margin:22px 0 6px 0;">Your submission</h2>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rowsHtml(rows)}</table>
<h2 style="font-family:${FONT};font-size:12px;font-weight:500;color:#8A8F98;text-transform:uppercase;letter-spacing:0.6px;margin:24px 0 6px 0;">What happens next</h2>
<p style="font-family:${FONT};font-size:14px;line-height:1.6;color:#4A4F57;margin:0;">Our hiring team will review your profile against the role requirements. If your background is a good match, we will contact you using the email or phone number you provided. Review times vary, so please allow some time for us to get back to you. You do not need to apply again.</p>
<p style="font-family:${FONT};font-size:14px;line-height:1.6;color:#4A4F57;margin:16px 0 0 0;">Questions? Reply to this email${contactEmail ? ` or write to <a href="mailto:${escapeHtml(contactEmail)}" style="color:${ORANGE};text-decoration:none;">${escapeHtml(contactEmail)}</a>` : ""} and quote your reference ID.</p>`;
  const html = layout({
    title: `Application received: ${app.jobTitle}`,
    badge: "Careers",
    bodyHtml: body,
    footerHtml: `${BRAND}${contactEmail ? ` &middot; <a href="mailto:${escapeHtml(contactEmail)}" style="color:#8A8F98;text-decoration:underline;">${escapeHtml(contactEmail)}</a>` : ""}<br>This email confirms an application submitted with ${escapeHtml(app.email)}. If this wasn't you, please ignore it.<br>&copy; ${new Date().getFullYear()} ${BRAND}`,
  });
  const text = `Thank you for applying, ${first}!

We have received your application for ${headerSafe(app.jobTitle)} at ${BRAND}.
Job listing: ${jobUrl}

YOUR SUBMISSION
${rowsText(rows)}

WHAT HAPPENS NEXT
Our hiring team will review your profile against the role requirements. If your background is a good match, we will contact you using the email or phone number you provided. Review times vary, so please allow some time for us to get back to you. You do not need to apply again.

${contactEmail ? `Questions? Reply to this email or write to ${contactEmail} and quote your reference ID.\n\n` : ""}${BRAND}`;
  return { subject: `Application received: ${headerSafe(app.jobTitle)} at ${BRAND}`, html, text };
}

export function buildAdminEmail(app: Application, job: Job | undefined, origin: string, cvNote: string) {
  const dashUrl = `${origin}/admin`;
  const rows: Row[] = [
    ["Job title", app.jobTitle],
    ["Department", job?.department],
    ["Job location", job?.location],
    ...applicantRows(app),
    ["Submitted", formatIst(app.createdAt)],
    ["Reference ID", app.id],
  ];
  const cover = app.coverNote?.trim()
    ? `<h2 style="font-family:${FONT};font-size:12px;font-weight:500;color:#8A8F98;text-transform:uppercase;letter-spacing:0.6px;margin:22px 0 6px 0;">Cover note</h2>
<div style="font-family:${FONT};font-size:13px;line-height:1.6;color:#1F2328;background-color:#ffffff;border-left:2px solid #EEEEEE;padding:4px 0 4px 14px;white-space:pre-wrap;">${escapeHtml(app.coverNote)}</div>`
    : "";
  const body = `
<h1 style="font-family:${FONT};font-size:20px;font-weight:500;color:#1F2328;margin:0 0 6px 0;">New application received</h1>
<p style="font-family:${FONT};font-size:14px;line-height:1.6;color:#4A4F57;margin:0 0 16px 0;"><strong>${escapeHtml(app.fullName)}</strong> applied for <strong>${escapeHtml(app.jobTitle)}</strong>. Replying to this email goes to the applicant.</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0">${rowsHtml(rows)}</table>
${cover}
<p style="font-family:${FONT};font-size:14px;line-height:1.6;color:#4A4F57;margin:20px 0 12px 0;">${escapeHtml(cvNote)}</p>
${button(dashUrl, "Open admin dashboard")}
<p style="font-family:${FONT};font-size:12px;color:#8A8F98;margin:6px 0 0 0;">Go to Careers &gt; Applicants.</p>`;
  const html = layout({
    title: `New application: ${app.jobTitle}`,
    badge: "Admin alert",
    bodyHtml: body,
    footerHtml: `${BRAND}<br>Automated careers notification. Replying goes to the applicant.`,
  });
  const text = `New application received

${rowsText(rows)}
${app.coverNote?.trim() ? `\nCOVER NOTE\n${app.coverNote}\n` : ""}
${cvNote}
Admin dashboard (Careers > Applicants): ${dashUrl}`;
  return {
    subject: `New application: ${headerSafe(app.jobTitle)} \u2014 ${headerSafe(app.fullName)}`,
    html,
    text,
  };
}

let warnedNoSmtp = false;

/**
 * Sends the applicant confirmation and the admin notification independently.
 * Never throws; logs only safe messages.
 */
export async function sendApplicationEmails(app: Application, job: Job | undefined, requestOrigin: string): Promise<void> {
  const user = getEnvVar("SMTP_USER");
  const pass = getEnvVar("SMTP_PASS");
  if (!user || !pass) {
    if (!warnedNoSmtp) {
      warnedNoSmtp = true;
      console.warn("Careers emails skipped: SMTP is not configured");
    }
    return;
  }

  const origin = siteOrigin(requestOrigin);
  const adminEmail = headerSafe(getEnvVar("CAREERS_NOTIFY_EMAIL") || getEnvVar("ADMIN_EMAIL") || getEnvVar("SUPER_ADMIN_EMAIL"));
  const contactEmail = isValidEmail(adminEmail) ? adminEmail : "";
  let transporter: ReturnType<typeof createTransport>;
  try {
    transporter = createTransport(user, pass);
  } catch (e) {
    console.error("Careers emails failed:", e instanceof Error ? e.message : "unknown error");
    return;
  }
  const logo = logoAttachment();
  const from = `"${BRAND} Careers" <${headerSafe(user)}>`;

  const sendApplicant = async () => {
    const applicantEmail = headerSafe(app.email);
    if (!isValidEmail(applicantEmail)) throw new Error("invalid applicant email");
    if (!job) throw new Error("job not found");
    const m = buildApplicantEmail(app, job, origin, contactEmail);
    await transporter.sendMail({
      from,
      to: applicantEmail,
      ...(contactEmail ? { replyTo: contactEmail } : {}),
      subject: m.subject,
      html: m.html,
      text: m.text,
      attachments: logo,
    });
  };

  const sendAdmin = async () => {
    if (!isValidEmail(adminEmail)) throw new Error("admin recipient not configured");
    const attachments: Array<Record<string, unknown>> = [...logo];
    let cvNote = "The CV is attached to this email.";
    try {
      const file = cvPath(app.cv.storedName);
      if (!file) throw new Error("bad path");
      if (statSync(file).size > MAX_ATTACH_BYTES) throw new Error("too large");
      attachments.push({
        filename: headerSafe(app.cv.originalName).replace(/[\\/]/g, "_") || "cv",
        content: readFileSync(file),
        contentType: app.cv.mime,
      });
    } catch {
      cvNote = "The CV could not be attached. It is available in the admin dashboard under Careers > Applicants.";
    }
    const m = buildAdminEmail(app, job, origin, cvNote);
    const applicantEmail = headerSafe(app.email);
    await transporter.sendMail({
      from,
      to: adminEmail,
      ...(isValidEmail(applicantEmail) ? { replyTo: applicantEmail } : {}),
      subject: m.subject,
      html: m.html,
      text: m.text,
      attachments: attachments as any,
    });
  };

  const results = await Promise.allSettled([sendApplicant(), sendAdmin()]);
  const names = ["applicant", "admin"];
  results.forEach((r, i) => {
    if (r.status === "fulfilled") console.log(`Application email sent (${names[i]})`);
    else console.error(`Application email failed (${names[i]}):`, r.reason instanceof Error ? r.reason.message : "unknown error");
  });
}
