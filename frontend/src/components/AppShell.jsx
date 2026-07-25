import React, { useEffect, useMemo, useState } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../lib/auth";
import client from "../lib/api";
import { Button } from "./ui/button";
import { LogOut, CalendarDays, CalendarClock, UtensilsCrossed, History, LayoutDashboard, Users, Clock, CalendarX2, FileText, Scale, ScanLine, ShieldCheck, MailCheck, Camera, Fingerprint, Settings } from "lucide-react";

function NavItem({ to, icon: Icon, label, testId }) {
  return (
    <NavLink
      to={to}
      data-testid={testId}
      className={({ isActive }) =>
        `flex items-center gap-3 px-3 py-2 rounded-lg text-sm transition-colors ${
          isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"
        }`
      }
    >
      <Icon size={18} />
      <span>{label}</span>
    </NavLink>
  );
}

export function AppShell({ children }) {
  const { user, logout } = useAuth();
  const [passkeysEnabled, setPasskeysEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    client.get("/auth/webauthn/status")
      .then(({ data }) => {
        if (!cancelled) setPasskeysEnabled(Boolean(data.enabled));
      })
      .catch(() => {
        if (!cancelled) setPasskeysEnabled(false);
      });
    return () => { cancelled = true; };
  }, [user?.id]);

  const nav = useMemo(() => {
    if (!user) return [];
    const passkeyItem = passkeysEnabled
      ? [{ to: "/me/security", icon: Fingerprint, label: "Passkeys", testId: `nav-${user.role}-passkeys` }]
      : [];
    if (user.role === "admin") {
      return [
        { to: "/admin", icon: LayoutDashboard, label: "Dashboard", testId: "nav-admin-dashboard" },
        { to: "/admin/employees", icon: Users, label: "Employees", testId: "nav-admin-employees" },
        { to: "/admin/meals-config", icon: Clock, label: "Meal Config", testId: "nav-admin-meals" },
        { to: "/admin/holidays", icon: CalendarX2, label: "Holidays", testId: "nav-admin-holidays" },
        { to: "/admin/reports", icon: FileText, label: "Reports", testId: "nav-admin-reports" },
        { to: "/admin/reconciliation", icon: Scale, label: "Reconciliation", testId: "nav-admin-reconciliation" },
        { to: "/admin/audit", icon: ShieldCheck, label: "Audit Log", testId: "nav-admin-audit" },
        { to: "/admin/emails", icon: MailCheck, label: "Emails Log", testId: "nav-admin-emails" },
        { to: "/admin/settings", icon: Settings, label: "Settings", testId: "nav-admin-settings" },
        ...passkeyItem,
      ];
    }
    if (user.role === "counter") {
      return [
        { to: "/counter", icon: ScanLine, label: "Scanner", testId: "nav-counter-scan" },
        ...passkeyItem,
      ];
    }
    return [
      { to: "/me/today", icon: CalendarDays, label: "Today", testId: "nav-emp-today" },
      { to: "/me/upcoming", icon: CalendarClock, label: "Upcoming", testId: "nav-emp-upcoming" },
      { to: "/me/scan", icon: Camera, label: "Scan", testId: "nav-emp-scan" },
      { to: "/collect", icon: UtensilsCrossed, label: "Collect", testId: "nav-emp-collect" },
      { to: "/me/history", icon: History, label: "History", testId: "nav-emp-history" },
      ...passkeyItem,
    ];
  }, [user, passkeysEnabled]);

  if (!user) return children;

  return (
    <div className="min-h-dvh flex flex-col lg:flex-row bg-background">
      <aside className="hidden lg:flex flex-col w-64 border-r bg-card p-4 gap-2">
        <div className="px-2 py-3">
          <div className="text-lg font-display font-semibold">Meal Register</div>
          <div className="text-xs text-muted-foreground">{user.role.toUpperCase()}</div>
        </div>
        <div className="space-y-1">
          {nav.map((n) => <NavItem key={n.to} {...n} />)}
        </div>
        <div className="mt-auto pt-4 border-t">
          <div className="px-2 pb-2 text-sm truncate">{user.name}</div>
          <Button variant="outline" className="w-full" onClick={logout} data-testid="logout-button">
            <LogOut size={16} className="mr-2" /> Logout
          </Button>
        </div>
      </aside>

      <div className="lg:hidden sticky top-0 z-30 border-b bg-card/95 backdrop-blur px-4 py-3 flex items-center justify-between">
        <div>
          <div className="text-base font-display font-semibold leading-tight">Meal Register</div>
          <div className="text-xs text-muted-foreground">{user.name} · {user.role}</div>
        </div>
        <div className="flex items-center gap-2">
          {passkeysEnabled ? (
            <Button size="sm" variant="outline" asChild data-testid="passkeys-button-mobile">
              <NavLink to="/me/security" aria-label="Passkeys settings">
                <Fingerprint size={14} />
              </NavLink>
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={logout} data-testid="logout-button-mobile">
            <LogOut size={14} />
          </Button>
        </div>
      </div>

      <main className="flex-1 min-w-0 pb-24 lg:pb-8">{children}</main>

      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t bg-card/95 backdrop-blur px-2 py-2 flex justify-around">
        {nav.slice(0, 5).map((n) => (
          <NavLink key={n.to} to={n.to} data-testid={n.testId + "-mobile"}
            className={({ isActive }) =>
              `flex flex-col items-center gap-1 px-3 py-1.5 rounded-md text-[11px] ${
                isActive ? "text-primary" : "text-muted-foreground"
              }`
            }>
            <n.icon size={20} />
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
