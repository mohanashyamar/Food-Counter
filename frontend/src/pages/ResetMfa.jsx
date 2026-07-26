import React, { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";

export default function ResetMfaPage() {
  const [sp] = useSearchParams();
  const [token, setToken] = useState(sp.get("token") || "");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const { confirmMfaResetToken } = useAuth();
  const nav = useNavigate();

  useEffect(() => {
    const t = sp.get("token") || "";
    if (t) {
      setToken(t);
      window.history.replaceState({}, "", "/reset-mfa");
    }
  }, [sp]);

  const handleConfirm = async () => {
    if (!token) {
      toast.error("Missing reset token");
      return;
    }
    setLoading(true);
    try {
      await confirmMfaResetToken(token);
      setDone(true);
      toast.success("Authenticator disabled — sign in to enroll again");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Reset failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-sm bg-primary text-primary-foreground grid place-items-center">
              <ShieldCheck size={18} />
            </div>
            <CardTitle className="text-xl font-display">Reset authenticator</CardTitle>
          </div>
          <p className="text-sm text-muted-foreground">
            This disables MFA on your admin account. After confirming, sign in and enroll a new authenticator.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {done ? (
            <Button className="w-full" onClick={() => nav("/login", { replace: true })} data-testid="reset-mfa-goto-login">
              Continue to sign in
            </Button>
          ) : (
            <Button
              className="w-full"
              disabled={loading || !token}
              onClick={handleConfirm}
              data-testid="reset-mfa-confirm"
            >
              {loading ? "Resetting…" : "Disable MFA and continue"}
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
