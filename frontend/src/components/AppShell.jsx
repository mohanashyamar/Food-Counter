import React, { useMemo, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Button } from "./ui/button";
import { BrandMark } from "./BrandMark";
import { PwaInstallBanner } from "./PwaInstallBanner";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from "./ui/drawer";
import {
  LogOut,
  CalendarDays,
  CalendarClock,
  UtensilsCrossed,
  History,
  LayoutDashboard,
  Users,
  Clock,
  CalendarX2,
  FileText,
  Scale,
  ScanLine,
  ShieldCheck,
  MailCheck,
  Camera,
  Fingerprint,
  Settings,
  MoreHorizontal,
} from "lucide-react";
import { useWebauthnStatus } from "../hooks/use-webauthn-status";

const MOBILE_PRIMARY_COUNT = 4;

function NavItem({ to, icon: Icon, label, testId, ink, onNavigate }) {
  return (
    <NavLink
      to={to}
      data-testid={testId}
      onClick={onNavigate}
      className={({ isActive }) =>
        ink
          ? `flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
              isActive
                ? "bg-primary-foreground/15 text-primary-foreground font-semibold border-l-2 border-success pl-[10px]"
                : "text-primary-foreground/85 hover:bg-primary-foreground/10"
            }`
          : `flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors ${
              isActive ? "bg-primary text-primary-foreground font-semibold" : "text-foreground hover:bg-muted"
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
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const { data: webauthnStatus } = useWebauthnStatus({ enabled: Boolean(user?.id) });
  const passkeysEnabled = Boolean(webauthnStatus?.enabled);
  /** Counter is a full-bleed kiosk — hide duplicate mobile chrome. */
  const isCounterKiosk = pathname === "/counter";
  const hideMobileTop = isCounterKiosk;
  const hideBottomNav = isCounterKiosk && user?.role === "counter";
  const hideDesktopRail = isCounterKiosk && user?.role === "counter";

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
        { to: "/counter", icon: ScanLine, label: "Counter", testId: "nav-counter-home" },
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

  const isInkRail = user.role === "admin" || user.role === "counter";
  const needsMore = nav.length > MOBILE_PRIMARY_COUNT;
  const primaryNav = needsMore ? nav.slice(0, MOBILE_PRIMARY_COUNT) : nav;
  const moreNav = needsMore ? nav.slice(MOBILE_PRIMARY_COUNT) : [];

  return (
    <div className={`min-h-dvh flex flex-col bg-background ${hideDesktopRail ? "" : "lg:flex-row"}`}>
      {!hideDesktopRail && (
      <aside className={`hidden lg:flex flex-col w-64 border-r p-4 gap-2 ${isInkRail ? "bg-primary text-primary-foreground border-primary" : "bg-card"}`}>
        <div className="px-2 py-3 space-y-2">
          <BrandMark size={14} onDark={isInkRail} />
          <div>
            <div className={`font-display text-lg font-bold tracking-tight ${isInkRail ? "text-primary-foreground" : "text-primary"}`}>
              Meal Register
            </div>
            <div className={`text-xs ${isInkRail ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
              {user.role.toUpperCase()}
            </div>
          </div>
        </div>
        <div className="space-y-1">
          {nav.map((n) => <NavItem key={n.to} {...n} ink={isInkRail} />)}
        </div>
        <div className={`mt-auto pt-4 border-t ${isInkRail ? "border-primary-foreground/20" : ""}`}>
          <div className={`px-2 pb-2 text-sm truncate ${isInkRail ? "text-primary-foreground/90" : ""}`}>{user.name}</div>
          <Button
            variant={isInkRail ? "secondary" : "outline"}
            className="w-full"
            onClick={logout}
            data-testid="logout-button"
          >
            <LogOut size={16} className="mr-2" /> Logout
          </Button>
        </div>
      </aside>
      )}

      {!hideMobileTop && (
        <div className="lg:hidden sticky top-0 z-30 border-b border-primary/15 bg-primary text-primary-foreground px-4 py-3 flex items-center justify-between">
          <div className="flex flex-col gap-1 min-w-0">
            <BrandMark size={14} onDark />
            <div className="min-w-0">
              <div className="font-display text-base font-bold leading-tight tracking-tight">Meal Register</div>
              <div className="text-xs text-primary-foreground/75 truncate">{user.name} · {user.role}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {passkeysEnabled ? (
              <Button size="sm" variant="secondary" className="min-h-11 min-w-11" asChild data-testid="passkeys-button-mobile">
                <NavLink to="/me/security" aria-label="Passkeys settings">
                  <Fingerprint size={14} />
                </NavLink>
              </Button>
            ) : null}
            <Button size="sm" variant="secondary" className="min-h-11 min-w-11" onClick={logout} data-testid="logout-button-mobile" aria-label="Log out">
              <LogOut size={14} />
            </Button>
          </div>
        </div>
      )}

      <main
        className={
          hideBottomNav
            ? "flex-1 min-w-0 min-h-0 flex flex-col"
            : isCounterKiosk
              ? "flex-1 min-w-0 min-h-0 flex flex-col pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8"
              : "flex-1 min-w-0 pb-[calc(5.5rem+env(safe-area-inset-bottom))] lg:pb-8"
        }
      >
        {!isCounterKiosk && (
          <div className="pt-3 lg:pt-4">
            <PwaInstallBanner />
          </div>
        )}
        {children}
      </main>

      {!hideBottomNav && (
        <nav
          className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t bg-card px-2 pt-2 flex justify-around"
          style={{ paddingBottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
          aria-label="Primary"
        >
          {primaryNav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              data-testid={n.testId + "-mobile"}
              className={({ isActive }) =>
                `flex flex-col items-center gap-1 px-3 py-1.5 text-xs min-w-0 ${
                  isActive ? "text-primary font-semibold" : "text-muted-foreground"
                }`
              }
            >
              <n.icon size={20} />
              <span className="truncate max-w-[4.5rem]">{n.label}</span>
            </NavLink>
          ))}
          {needsMore && (
            <button
              type="button"
              data-testid="nav-more-mobile"
              aria-label="More navigation"
              onClick={() => setMoreOpen(true)}
              className={`flex flex-col items-center gap-1 px-3 py-1.5 text-xs ${
                moreOpen ? "text-primary font-semibold" : "text-muted-foreground"
              }`}
            >
              <MoreHorizontal size={20} />
              <span>More</span>
            </button>
          )}
        </nav>
      )}

      <Drawer open={moreOpen} onOpenChange={setMoreOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>More</DrawerTitle>
          </DrawerHeader>
          <div className="px-4 pb-6 space-y-1">
            {moreNav.map((n) => (
              <NavItem
                key={n.to}
                {...n}
                ink={false}
                onNavigate={() => setMoreOpen(false)}
              />
            ))}
          </div>
        </DrawerContent>
      </Drawer>
    </div>
  );
}
