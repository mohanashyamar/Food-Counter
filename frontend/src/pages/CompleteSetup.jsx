import React, { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { passwordLooksValid } from "../lib/password";
import { ShieldCheck } from "lucide-react";

export default function CompleteSetupPage() {
  const { user, bootstrapped, loading: authLoading, completeSetup, logout } = useAuth();
  const nav = useNavigate();
  const [name, setName] = useState(user?.name && user.name !== "Provisional Admin" ? user.name : "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user?.name && user.name !== "Provisional Admin") {
      setName(user.name);
    }
  }, [user?.name]);

  if (!bootstrapped || authLoading) {
    return <div className="min-h-dvh grid place-items-center text-sm text-muted-foreground">Loading…</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!user.must_complete_setup) return <Navigate to="/" replace />;

  const submit = async (e) => {
    e.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes("@")) {
      return toast.error("Enter a real email address");
    }
    if (normalized === "admin") {
      return toast.error("Choose a real email address");
    }
    if (!passwordLooksValid(password)) {
      return toast.error("Password must be at least 8 characters and include letters and numbers");
    }
    if (password !== confirm) {
      return toast.error("Passwords do not match");
    }
    setLoading(true);
    try {
      await completeSetup({ email: normalized, new_password: password, name: name.trim() || undefined });
      toast.success("Admin account ready");
      nav("/admin", { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Setup failed — sign in with admin / admin and try again");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-lg bg-primary text-primary-foreground grid place-items-center">
              <ShieldCheck size={18} />
            </div>
            <CardTitle className="text-xl font-display">First-time admin setup</CardTitle>
          </div>
          <p className="text-sm text-muted-foreground">
            Replace the temporary <code className="text-xs">admin</code> login with your email and a strong password.
            If you leave before finishing, restart the backend and begin again with admin / admin.
          </p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4" data-testid="complete-setup-form">
            <div className="space-y-1.5">
              <Label htmlFor="setup-name">Display name</Label>
              <Input
                id="setup-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Site Admin"
                autoComplete="name"
                data-testid="setup-name-input"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setup-email">Work email</Label>
              <Input
                id="setup-email"
                type="email"
                required
                autoFocus
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@company.com"
                autoComplete="username"
                data-testid="setup-email-input"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setup-password">New password</Label>
              <Input
                id="setup-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                data-testid="setup-password-input"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="setup-confirm">Confirm password</Label>
              <Input
                id="setup-confirm"
                type="password"
                required
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                autoComplete="new-password"
                data-testid="setup-confirm-input"
              />
            </div>
            <Button className="w-full" disabled={loading} data-testid="setup-submit">
              {loading ? "Saving…" : "Finish setup"}
            </Button>
            <Button type="button" variant="ghost" className="w-full" onClick={logout} data-testid="setup-cancel">
              Sign out
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
