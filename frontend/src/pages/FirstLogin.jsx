import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import { passwordLooksValid } from "../lib/password";

export default function FirstLoginPage() {
  const { firstLogin, user } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [email, setEmail] = useState(loc.state?.email || user?.email || "");
  const [temp, setTemp] = useState("");
  const [newPw, setNewPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!passwordLooksValid(newPw)) {
      return toast.error("Password must be at least 8 characters and include letters and numbers");
    }
    if (newPw !== confirm) return toast.error("Passwords do not match");
    setLoading(true);
    try {
      const data = await firstLogin(email.trim().toLowerCase(), temp, newPw);
      toast.success("Password set. You're in.");
      const home = data.role === "admin" ? "/admin" : data.role === "counter" ? "/counter" : "/me/today";
      nav(home, { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Reset failed");
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-lg bg-primary text-primary-foreground grid place-items-center"><KeyRound size={18} /></div>
            <CardTitle className="text-xl font-display">Set your password</CardTitle>
          </div>
          <p className="text-sm text-muted-foreground">You&apos;re using a temporary password. Please set a new one to continue (8+ characters, letters and numbers).</p>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4" data-testid="first-login-form">
            <div className="space-y-1.5"><Label>Email</Label><Input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} data-testid="first-login-email" /></div>
            <div className="space-y-1.5"><Label>Temporary password</Label><Input type="password" required value={temp} onChange={(e) => setTemp(e.target.value)} data-testid="first-login-temp" /></div>
            <div className="space-y-1.5"><Label>New password</Label><Input type="password" required value={newPw} onChange={(e) => setNewPw(e.target.value)} data-testid="first-login-new" /></div>
            <div className="space-y-1.5"><Label>Confirm new password</Label><Input type="password" required value={confirm} onChange={(e) => setConfirm(e.target.value)} data-testid="first-login-confirm" /></div>
            <Button className="w-full" disabled={loading} data-testid="first-login-submit">{loading ? "Saving..." : "Set password"}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
