/** Client-side password shape check (server still enforces the real policy). */
export function passwordLooksValid(password) {
  const value = String(password || "");
  if (value.length < 8) return false;
  const hasLetter = /[A-Za-z]/.test(value);
  const hasNumber = /\d/.test(value);
  return hasLetter && hasNumber;
}
