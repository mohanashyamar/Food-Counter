import { passwordSchema } from "./schemas/auth";

/** Client-side password shape check (mirrors backend `_validate_password`). */
export function passwordLooksValid(password) {
  return passwordSchema.safeParse(password).success;
}
