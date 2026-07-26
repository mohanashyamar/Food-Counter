import { Suspense, lazy } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { RoleGate } from "./components/RoleGate";
import { AppShell } from "./components/AppShell";
import { Toaster } from "./components/ui/sonner";
import { ServiceWorkerUpdateToast } from "./components/ServiceWorkerUpdateToast";
import "./App.css";

import LoginPage from "./pages/Login";
import FirstLoginPage from "./pages/FirstLogin";
import CompleteSetupPage from "./pages/CompleteSetup";
import ResetPasswordPage from "./pages/ResetPassword";
import ResetMfaPage from "./pages/ResetMfa";

const EmployeeToday = lazy(() => import("./pages/EmployeeToday"));
const EmployeeUpcoming = lazy(() => import("./pages/EmployeeUpcoming"));
const EmployeeCollect = lazy(() => import("./pages/EmployeeCollect"));
const EmployeeHistory = lazy(() => import("./pages/EmployeeHistory"));
const EmployeeScan = lazy(() => import("./pages/EmployeeScan"));
const CounterScan = lazy(() => import("./pages/CounterScan"));
const PasskeysSettings = lazy(() => import("./pages/PasskeysSettings"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminEmployees = lazy(() => import("./pages/AdminEmployees"));
const AdminMealsConfig = lazy(() => import("./pages/AdminMealsConfig"));
const AdminHolidays = lazy(() => import("./pages/AdminHolidays"));
const AdminReports = lazy(() => import("./pages/AdminReports"));
const AdminReconciliation = lazy(() => import("./pages/AdminReconciliation"));
const AdminAudit = lazy(() => import("./pages/AdminAudit"));
const AdminEmailsLog = lazy(() => import("./pages/AdminEmailsLog"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));

function BootFallback() {
  return (
    <div className="min-h-dvh px-4 py-6 text-sm text-muted-foreground" role="status">
      Loading…
    </div>
  );
}

function HomeRedirect() {
  const { user, bootstrapped, loading } = useAuth();
  if (!bootstrapped || loading) {
    return <BootFallback />;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_complete_setup) return <Navigate to="/setup" replace />;
  if (user.must_reset_password) return <Navigate to="/first-login" replace />;
  if (user.mfa_required || user.mfa_enrollment_required) return <Navigate to="/login" replace />;
  const home = user.role === "admin" ? "/admin" : user.role === "counter" ? "/counter" : "/me/today";
  return <Navigate to={home} replace />;
}

function Shell({ children }) {
  return <AppShell>{children}</AppShell>;
}

function RouteFallback({ variant = "default" }) {
  if (variant === "table") {
    return (
      <div className="px-4 py-6 space-y-3" role="status" aria-label="Loading">
        <div className="h-6 w-40 rounded-md bg-primary/10 animate-pulse" />
        <div className="h-4 w-64 rounded-md bg-primary/10 animate-pulse" />
        <div className="h-48 w-full rounded-md bg-primary/10 animate-pulse" />
      </div>
    );
  }
  if (variant === "cards") {
    return (
      <div className="max-w-3xl mx-auto px-4 py-6 space-y-4" role="status" aria-label="Loading">
        <div className="h-6 w-32 rounded-md bg-primary/10 animate-pulse" />
        <div className="h-28 w-full rounded-md bg-primary/10 animate-pulse" />
        <div className="h-28 w-full rounded-md bg-primary/10 animate-pulse" />
        <div className="h-28 w-full rounded-md bg-primary/10 animate-pulse" />
      </div>
    );
  }
  return (
    <div className="px-4 py-6 min-h-[40vh] text-sm text-muted-foreground" role="status">
      Loading…
    </div>
  );
}

function LazyRoute({ children, variant = "default" }) {
  return <Suspense fallback={<RouteFallback variant={variant} />}>{children}</Suspense>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster richColors position="top-center" />
        <ServiceWorkerUpdateToast />
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<CompleteSetupPage />} />
          <Route path="/first-login" element={<FirstLoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
          <Route path="/reset-mfa" element={<ResetMfaPage />} />

          <Route path="/me/today" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><LazyRoute><EmployeeToday /></LazyRoute></Shell></RoleGate>} />
          <Route path="/me/upcoming" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><LazyRoute><EmployeeUpcoming /></LazyRoute></Shell></RoleGate>} />
          <Route path="/collect" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><LazyRoute><EmployeeCollect /></LazyRoute></Shell></RoleGate>} />
          <Route path="/me/scan" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><LazyRoute><EmployeeScan /></LazyRoute></Shell></RoleGate>} />
          <Route path="/me/qr" element={<Navigate to="/me/scan" replace />} />
          <Route path="/me/history" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><LazyRoute><EmployeeHistory /></LazyRoute></Shell></RoleGate>} />
          <Route path="/me/security" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><LazyRoute variant="cards"><PasskeysSettings /></LazyRoute></Shell></RoleGate>} />

          <Route path="/admin" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="cards"><AdminDashboard /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/employees" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="table"><AdminEmployees /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/meals-config" element={<RoleGate roles={["admin"]}><Shell><LazyRoute><AdminMealsConfig /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/holidays" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="table"><AdminHolidays /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/reports" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="table"><AdminReports /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/reconciliation" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="table"><AdminReconciliation /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/audit" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="table"><AdminAudit /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/emails" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="table"><AdminEmailsLog /></LazyRoute></Shell></RoleGate>} />
          <Route path="/admin/settings" element={<RoleGate roles={["admin"]}><Shell><LazyRoute variant="cards"><AdminSettings /></LazyRoute></Shell></RoleGate>} />

          <Route path="/counter" element={<RoleGate roles={["counter", "admin"]}><Shell><LazyRoute><CounterScan /></LazyRoute></Shell></RoleGate>} />

          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
