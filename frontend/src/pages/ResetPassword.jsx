import React, { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { passwordLooksValid } from "../lib/password";

export default function ResetPasswordPage() {
  const [sp] = useSearchParams();
  const [token, setToken] = useState(sp.get("token") || "");
  const [pw, setPw] = useState("");
  const [c, setC] = useState("");
  const [loading, setLoading] = useState(false);
  const { resetPassword } = useAuth();
  const nav = useNavigate();

  useEffect(() => {
    const t = sp.get("token") || "";
    if (t) {
      setToken(t);
      window.history.replaceState({}, "", "/reset-password");
    }
  }, [sp]);

  const submit = async (e) => {
    e.preventDefault();
    if (!passwordLooksValid(pw)) {
      return toast.error("Password must be at least 8 characters and include letters and numbers");
    }
    if (pw !== c) return toast.error("Passwords do not match");
    setLoading(true);
    try {
      const data = await resetPassword(token, pw);
      toast.success("Password updated");
      const home = data.role === "admin" ? "/admin" : data.role === "counter" ? "/counter" : "/me/today";
      nav(home, { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Reset failed");
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle>Reset password</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-1.5"><Label>New password</Label><Input type="password" required value={pw} onChange={(e) => setPw(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>Confirm</Label><Input type="password" required value={c} onChange={(e) => setC(e.target.value)} /></div>
            <Button className="w-full" disabled={loading || !token}>{loading ? "Saving..." : "Update password"}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
