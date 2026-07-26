import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { resolveGateRedirect } from "../lib/roleHome";

export function RoleGate({ roles, children }) {
  const { user, bootstrapped, loading } = useAuth();
  const loc = useLocation();
  if (!bootstrapped || loading) {
    return <div className="min-h-dvh px-4 py-6 text-sm text-muted-foreground" role="status">Loading…</div>;
  }
  const target = resolveGateRedirect({ user, roles });
  if (target === "/login") return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (target) return <Navigate to={target} replace />;
  return children;
}
