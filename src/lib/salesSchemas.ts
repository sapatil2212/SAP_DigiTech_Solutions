import { z } from "zod";
import { EMPLOYEE_ROLES, passwordSchema } from "./employeeSchemas";

const phone = z
  .string()
  .trim()
  .regex(/^\+?[0-9][0-9\s-]{6,18}[0-9]$/, "Enter a valid phone number");
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a valid date");

/** Admin creates a sales employee. A temporary password is generated server-side. */
export const adminEmployeeCreateSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(100),
  email: z.string().trim().toLowerCase().email("Enter a valid email").max(254),
  phone,
  department: z.string().trim().min(2).max(80).default("Sales"),
  designation: z.string().trim().min(2, "Job title is required").max(100),
  role: z.enum(["executive", "manager"]),
  managerId: z.string().uuid().nullable().optional(),
  territory: z.string().trim().max(80).optional().or(z.literal("")),
  joiningDate: isoDate.optional().or(z.literal("")),
});
export type AdminEmployeeCreate = z.infer<typeof adminEmployeeCreateSchema>;

export const adminEmployeeUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100),
    phone,
    department: z.string().trim().min(2).max(80),
    designation: z.string().trim().min(2).max(100),
    role: z.enum(EMPLOYEE_ROLES),
    managerId: z.string().uuid().nullable(),
    territory: z.string().trim().max(80).nullable(),
    joiningDate: isoDate.nullable(),
    isActive: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update");
export type AdminEmployeeUpdate = z.infer<typeof adminEmployeeUpdateSchema>;

export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: passwordSchema });

export interface SalesEmployeeRow {
  id: string;
  employeeCode: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  role: string;
  isActive: boolean;
  territory: string | null;
  joiningDate: string | null;
  managerId: string | null;
  managerName: string | null;
  lastLoginAt: string | null;
  leadCount: number;
  openPipeline: number;
  wonValue: number;
}
