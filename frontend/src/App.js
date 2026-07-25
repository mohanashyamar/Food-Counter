import { useEffect } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { RoleGate } from "./components/RoleGate";
import { AppShell } from "./components/AppShell";
import { Toaster } from "./components/ui/sonner";
import "./App.css";

import LoginPage from "./pages/Login";
import FirstLoginPage from "./pages/FirstLogin";
import CompleteSetupPage from "./pages/CompleteSetup";
import ResetPasswordPage from "./pages/ResetPassword";
import EmployeeToday from "./pages/EmployeeToday";
import EmployeeUpcoming from "./pages/EmployeeUpcoming";
import EmployeeCollect from "./pages/EmployeeCollect";
import EmployeeScan from "./pages/EmployeeScan";
import EmployeeHistory from "./pages/EmployeeHistory";
import AdminDashboard from "./pages/AdminDashboard";
import AdminEmployees from "./pages/AdminEmployees";
import AdminMealsConfig from "./pages/AdminMealsConfig";
import AdminHolidays from "./pages/AdminHolidays";
import AdminReports from "./pages/AdminReports";
import AdminReconciliation from "./pages/AdminReconciliation";
import AdminAudit from "./pages/AdminAudit";
import AdminEmailsLog from "./pages/AdminEmailsLog";
import AdminSettings from "./pages/AdminSettings";
import CounterScan from "./pages/CounterScan";
import PasskeysSettings from "./pages/PasskeysSettings";

function HomeRedirect() {
  const { user, bootstrapped, loading } = useAuth();
  if (!bootstrapped || loading) {
    return <div className="min-h-dvh grid place-items-center text-sm text-muted-foreground">Loading…</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (user.must_complete_setup) return <Navigate to="/setup" replace />;
  if (user.must_reset_password) return <Navigate to="/first-login" replace />;
  if (user.mfa_required) return <Navigate to="/login" replace />;
  const home = user.role === "admin" ? "/admin" : user.role === "counter" ? "/counter" : "/me/today";
  return <Navigate to={home} replace />;
}

function Shell({ children }) { return <AppShell>{children}</AppShell>; }

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster richColors position="top-center" />
        <Routes>
          <Route path="/" element={<HomeRedirect />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<CompleteSetupPage />} />
          <Route path="/first-login" element={<FirstLoginPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />

          <Route path="/me/today" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><EmployeeToday /></Shell></RoleGate>} />
          <Route path="/me/upcoming" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><EmployeeUpcoming /></Shell></RoleGate>} />
          <Route path="/collect" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><EmployeeCollect /></Shell></RoleGate>} />
          <Route path="/me/scan" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><EmployeeScan /></Shell></RoleGate>} />
          <Route path="/me/qr" element={<Navigate to="/me/scan" replace />} />
          <Route path="/me/history" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><EmployeeHistory /></Shell></RoleGate>} />
          <Route path="/me/security" element={<RoleGate roles={["employee", "admin", "counter"]}><Shell><PasskeysSettings /></Shell></RoleGate>} />

          <Route path="/admin" element={<RoleGate roles={["admin"]}><Shell><AdminDashboard /></Shell></RoleGate>} />
          <Route path="/admin/employees" element={<RoleGate roles={["admin"]}><Shell><AdminEmployees /></Shell></RoleGate>} />
          <Route path="/admin/meals-config" element={<RoleGate roles={["admin"]}><Shell><AdminMealsConfig /></Shell></RoleGate>} />
          <Route path="/admin/holidays" element={<RoleGate roles={["admin"]}><Shell><AdminHolidays /></Shell></RoleGate>} />
          <Route path="/admin/reports" element={<RoleGate roles={["admin"]}><Shell><AdminReports /></Shell></RoleGate>} />
          <Route path="/admin/reconciliation" element={<RoleGate roles={["admin"]}><Shell><AdminReconciliation /></Shell></RoleGate>} />
          <Route path="/admin/audit" element={<RoleGate roles={["admin"]}><Shell><AdminAudit /></Shell></RoleGate>} />
          <Route path="/admin/emails" element={<RoleGate roles={["admin"]}><Shell><AdminEmailsLog /></Shell></RoleGate>} />
          <Route path="/admin/settings" element={<RoleGate roles={["admin"]}><Shell><AdminSettings /></Shell></RoleGate>} />

          <Route path="/counter" element={<RoleGate roles={["counter", "admin"]}><Shell><CounterScan /></Shell></RoleGate>} />

          <Route path="*" element={<HomeRedirect />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
