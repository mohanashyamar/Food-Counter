/** Maps a user role to its default landing route. */
export const roleHome = (role) => {
  if (role === "admin") return "/admin";
  if (role === "counter") return "/counter";
  return "/me/today";
};

/**
 * Ordered post-auth navigation target after login / password flows.
 * Returns null when the caller should stay on the current auth screen
 * (MFA enroll or MFA verify).
 */
export const resolvePostAuthPath = (data, { fromPath } = {}) => {
  if (!data) return "/login";
  if (data.must_complete_setup) return "/setup";
  if (data.must_reset_password) return "/first-login";
  if (data.mfa_enrollment_required || data.mfa_required) return null;
  const home = roleHome(data.role);
  const allowedHomes = new Set([
    "/admin", "/admin/settings", "/counter", "/collect",
    "/me/today", "/me/upcoming", "/me/scan", "/me/history", "/me/security",
  ]);
  const cleaned = typeof fromPath === "string" ? fromPath.split("?")[0] : "";
  return allowedHomes.has(cleaned) ? cleaned : home;
};

/**
 * Resolves the redirect target for a guarded route, or null when the user is
 * allowed to view it.
 */
export const resolveGateRedirect = ({ user, roles }) => {
  if (!user) return "/login";
  if (user.must_complete_setup) return "/setup";
  if (user.must_reset_password) return "/first-login";
  if (user.mfa_required || user.mfa_enrollment_required) return "/login";
  if (roles && !roles.includes(user.role)) return roleHome(user.role);
  return null;
};
