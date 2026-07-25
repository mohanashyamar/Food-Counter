/** Maps a user role to its default landing route. */
export const roleHome = (role) => {
  if (role === "admin") return "/admin";
  if (role === "counter") return "/counter";
  return "/me/today";
};

/**
 * Resolves the redirect target for a guarded route, or null when the user is
 * allowed to view it.
 */
export const resolveGateRedirect = ({ user, roles }) => {
  if (!user) return "/login";
  if (user.must_complete_setup) return "/setup";
  if (user.must_reset_password) return "/first-login";
  if (roles && !roles.includes(user.role)) return roleHome(user.role);
  return null;
};
