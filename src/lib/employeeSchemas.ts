import { z } from "zod";

// Shared by the employee forms (client) and /api/employee/* (server).


export const ONBOARDING_STEPS = [
  { key: "personal", title: "Personal details", description: "Contact and address information" },
  { key: "emergency", title: "Emergency contact", description: "Who we should reach in an emergency" },
  { key: "professional", title: "Professional background", description: "Education, experience and skills" },
  { key: "itSetup", title: "IT & workspace setup", description: "Equipment and tool access requests" },
  { key: "policies", title: "Policies & agreements", description: "Review and accept company policies" },
  { key: "review", title: "Review & submit", description: "Confirm your details" },
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]["key"];

export const SOFTWARE_ACCESS = [
  "Company email & calendar",
  "Source control (Git)",
  "Project management (Jira / Trello)",
  "Team chat (Slack / Teams)",
  "Cloud console",
  "Design tools (Figma)",
  "VPN",
] as const;

export const POLICIES = [
  { key: "nda", title: "Confidentiality & NDA", text: "I will keep all client, product and company information confidential during and after my employment." },
  { key: "ip", title: "Intellectual property", text: "I agree that work created in the course of my employment belongs to SAP DigiTech Solutions." },
  { key: "itUse", title: "IT acceptable use", text: "I will use company devices, accounts and networks securely and only for authorised purposes." },
  { key: "conduct", title: "Code of conduct", text: "I will follow the company code of conduct, including anti-harassment and equal opportunity policies." },
  { key: "privacy", title: "Data protection & privacy", text: "I consent to the processing of my personal data for employment and payroll purposes." },
] as const;

const text = (min: number, max: number, label: string) =>
  z
    .string({ required_error: `${label} is required` })
    .trim()
    .min(min, `${label} is required`)
    .max(max, `${label} is too long`);

const phone = z
  .string({ required_error: "Phone number is required" })
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{6,18}[0-9]$/, "Enter a valid phone number");

export const passwordSchema = z
  .string({ required_error: "Password is required" })
  .min(10, "Use at least 10 characters")
  .max(128, "Password is too long")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/[0-9]/, "Include a number");

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");

export const signupSchema = z.object({
  fullName: text(2, 100, "Full name"),
  email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
  phone,
  department: text(2, 80, "Department"),
  designation: text(2, 100, "Job title"),
  password: passwordSchema,
  accessCode: z.string().trim().max(100).optional(),
});
export type SignupInput = z.infer<typeof signupSchema>;

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(1024),
});

export const personalSchema = z.object({
  dateOfBirth: isoDate,
  addressLine: text(5, 200, "Address"),
  city: text(2, 80, "City"),
});

export const emergencySchema = z.object({
  contactName: text(2, 100, "Contact name"),
  relationship: text(2, 50, "Relationship"),
  contactPhone: phone,
});

export const professionalSchema = z.object({
  highestQualification: text(2, 120, "Qualification"),
  totalExperienceYears: z.coerce.number({ invalid_type_error: "Enter a number" }).min(0).max(60),
  skills: text(2, 500, "Key skills"),
});

export const itSetupSchema = z.object({
  operatingSystem: z.enum(["Windows", "macOS", "Linux"]),
  deviceRequirement: z.enum(["Company laptop", "Own device (BYOD)"]),
  softwareAccess: z.array(z.enum(SOFTWARE_ACCESS)).max(SOFTWARE_ACCESS.length),
});

export const policiesSchema = z.object({
  accepted: z.array(z.enum(POLICIES.map((p) => p.key) as [string, ...string[]])).refine(
    (a) => POLICIES.every((p) => a.includes(p.key)),
    "You must accept every policy to continue",
  ),
  signatureName: text(2, 100, "Typed signature"),
});

export const stepSchemas = {
  personal: personalSchema,
  emergency: emergencySchema,
  professional: professionalSchema,
  itSetup: itSetupSchema,
  policies: policiesSchema,
} as const;

export type StepDataKey = keyof typeof stepSchemas;
export const isStepDataKey = (k: string): k is StepDataKey => k in stepSchemas;

export type OnboardingData = Partial<{ [K in StepDataKey]: z.infer<(typeof stepSchemas)[K]> }>;

export type OnboardingStatus = "not_started" | "in_progress" | "submitted";

export interface PublicEmployee {
  id: string;
  employeeCode: string;
  email: string;
  fullName: string;
  phone: string;
  department: string;
  designation: string;
  role: EmployeeRole;
  isActive: boolean;
  territory: string | null;
  joiningDate: string | null;
  managerId: string | null;
  onboardingStatus: OnboardingStatus;
  onboardingData: OnboardingData;
  onboardingSubmittedAt: string | null;
}

// ───────────── role → dashboard ─────────────
export type DashboardKind = "sales";

export const EMPLOYEE_ROLES = ["staff", "executive", "manager"] as const;
export type EmployeeRole = (typeof EMPLOYEE_ROLES)[number];

/** Role assigned at self sign-up: sales-looking roles start as executives, everyone else as general staff. */
export const initialRoleFor = (department: string, designation: string): EmployeeRole =>
  /sales|business development|account executive/i.test(`${department} ${designation}`) ? "executive" : "staff";

/** Which role dashboard an employee lands on after sign-in (null = onboarding only). */
export function dashboardKindFor(e: Pick<PublicEmployee, "role">): DashboardKind | null {
  return e.role === "executive" || e.role === "manager" ? "sales" : null;
}

export const homePathFor = (e: Pick<PublicEmployee, "role">): "/sales" | "/onboarding" =>
  dashboardKindFor(e) === "sales" ? "/sales" : "/onboarding";

// ───────────── sales leads ─────────────
export const LEAD_STAGES = ["New", "Contacted", "Qualified", "Proposal", "Won", "Lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];
export const LEAD_SOURCES = ["Website", "Referral", "LinkedIn", "Cold call", "Event", "Other"] as const;

export const leadSchema = z.object({
  name: text(2, 100, "Contact name"),
  company: z.string().trim().max(120).optional().or(z.literal("")),
  phone: z.string().trim().max(30).optional().or(z.literal("")),
  email: z.string().trim().max(254).email("Enter a valid email").optional().or(z.literal("")),
  source: z.enum(LEAD_SOURCES),
  stage: z.enum(LEAD_STAGES),
  value: z.coerce.number({ invalid_type_error: "Enter an amount" }).min(0).max(1_000_000_000),
  nextFollowUp: isoDate.optional().or(z.literal("")),
  notes: z.string().trim().max(500).optional().or(z.literal("")),
});
export type LeadInput = z.infer<typeof leadSchema>;

export interface Lead extends Omit<LeadInput, "nextFollowUp" | "company" | "phone" | "email" | "notes"> {
  id: string;
  company: string;
  phone: string;
  email: string;
  notes: string;
  nextFollowUp: string | null;
  createdAt: string;
  updatedAt: string;
}
