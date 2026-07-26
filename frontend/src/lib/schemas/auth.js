import { z } from "zod";

/** Matches backend `_validate_password` + max length 128. */
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password must be at most 128 characters")
  .refine((value) => /[A-Za-z]/.test(value) && /\d/.test(value), {
    message: "Password must include both letters and numbers",
  });

export const emailSchema = z
  .string()
  .trim()
  .min(1, "Email is required")
  .email("Enter a valid email")
  .max(254)
  .transform((value) => value.toLowerCase());

export const loginSchema = z.object({
  email: z.string().trim().min(1, "Email or username is required").max(254),
  password: z.string().min(1, "Password is required").max(128),
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const mfaCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(6, "Enter a 6-digit code or recovery code")
    .max(64)
    .refine((value) => /^\d{6}$/.test(value) || value.length >= 8, {
      message: "Enter a 6-digit authenticator code or recovery code",
    }),
});

export const completeSetupSchema = z
  .object({
    name: z.string().trim().max(120).optional().or(z.literal("")),
    email: emailSchema.refine((value) => value !== "admin", {
      message: "Choose a real email address",
    }),
    new_password: passwordSchema,
    confirm: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.new_password === data.confirm, {
    message: "Passwords do not match",
    path: ["confirm"],
  });

export const firstLoginSchema = z
  .object({
    email: emailSchema,
    temp_password: z.string().min(1, "Temporary password is required").max(128),
    new_password: passwordSchema,
    confirm: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.new_password === data.confirm, {
    message: "Passwords do not match",
    path: ["confirm"],
  });

export const resetPasswordSchema = z
  .object({
    new_password: passwordSchema,
    confirm: z.string().min(1, "Confirm your password"),
  })
  .refine((data) => data.new_password === data.confirm, {
    message: "Passwords do not match",
    path: ["confirm"],
  });

export const USER_ROLES = ["employee", "counter", "admin"];

export const employeeCreateSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(120),
  employee_code: z
    .string()
    .trim()
    .min(1, "Employee code is required")
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, "Use letters, numbers, _ or - only"),
  email: emailSchema,
  department: z.string().trim().min(1, "Department is required").max(120),
  phone: z.string().trim().max(32).optional().or(z.literal("")),
  role: z.enum(["employee", "counter", "admin"]),
});

/** Same shape as create, plus optional password change on edit. */
export const employeeEditSchema = employeeCreateSchema.extend({
  new_password: z
    .string()
    .max(128)
    .optional()
    .or(z.literal(""))
    .refine(
      (value) => !value || (value.length >= 8 && /[A-Za-z]/.test(value) && /\d/.test(value)),
      { message: "Password must be at least 8 characters and include letters and numbers" },
    ),
});

export const holidayCreateSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a valid date"),
  reason: z.string().trim().max(200).optional().or(z.literal("")),
});

export const bulkRegisterSchema = z
  .object({
    start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Start date required"),
    end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "End date required"),
    excludeHolidays: z.boolean(),
    includeWeekends: z.boolean(),
  })
  .refine((data) => data.end >= data.start, {
    message: "End date must be on or after start date",
    path: ["end"],
  })
  .refine((data) => {
    const start = new Date(`${data.start}T00:00:00`);
    const end = new Date(`${data.end}T00:00:00`);
    const days = Math.round((end - start) / 86400000) + 1;
    return days <= 90;
  }, {
    message: "Date range cannot exceed 90 days",
    path: ["end"],
  });
