import React, { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import client from "../lib/api";
import { UtensilsCrossed, LogIn, ShieldCheck, Fingerprint } from "lucide-react";
import { getPasskeyHintEmail, isWebAuthnSupported } from "../lib/webauthn";

export default function LoginPage() {
  const { login, loginWithPasskey, verifyMfa } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [email, setEmail] = useState(() => getPasskeyHintEmail() || "");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [mfaPending, setMfaPending] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [passkeysEnabled, setPasskeysEnabled] = useState(false);
  const showPasskey = passkeysEnabled && isWebAuthnSupported() && Boolean(getPasskeyHintEmail());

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
  }, []);

  const goHome = (data) => {
    if (data.must_complete_setup) {
      nav("/setup", { replace: true });
      return;
    }
    if (data.must_reset_password) {
      nav("/first-login", { state: { email: email.trim().toLowerCase() } });
      return;
    }
    const roleHome = data.role === "admin" ? "/admin" : data.role === "counter" ? "/counter" : "/me/today";
    const fromPath = typeof loc.state?.from === "string" ? loc.state.from.split("?")[0] : "";
    const allowedHomes = new Set([
      "/admin", "/counter", "/collect",
      "/me/today", "/me/upcoming", "/me/scan", "/me/history", "/me/security",
    ]);
    nav(allowedHomes.has(fromPath) ? fromPath : roleHome, { replace: true });
  };

  const submit = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const data = await login(email.trim().toLowerCase(), password);
      if (data.mfa_required) {
        setMfaPending(true);
        toast.message("Enter your authenticator code");
        return;
      }
      toast.success(`Welcome, ${data.name}`);
      goHome(data);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Login failed");
    } finally { setLoading(false); }
  };

  const submitPasskey = async () => {
    const normalized = email.trim().toLowerCase();
    if (!normalized.includes("@")) {
      toast.error("Enter your email to sign in with a passkey");
      return;
    }
    setLoading(true);
    try {
      const data = await loginWithPasskey(normalized);
      toast.success(`Welcome, ${data.name}`);
      goHome(data);
    } catch (err) {
      if (err?.name === "NotAllowedError") {
        toast.message("Passkey sign-in cancelled");
      } else {
        toast.error(err?.response?.data?.detail || err?.message || "Passkey sign-in failed");
      }
    } finally {
      setLoading(false);
    }
  };

  const submitMfa = async (e) => {
    e.preventDefault();
    setLoading(true);
    try {
      const data = await verifyMfa(mfaCode.trim());
      toast.success(`Welcome, ${data.name}`);
      goHome(data);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Invalid MFA code");
    } finally { setLoading(false); }
  };

  const sendForgot = async () => {
    if (!forgotEmail.includes("@")) return toast.error("Enter a valid email");
    try {
      await client.post("/auth/forgot-password", { email: forgotEmail.trim().toLowerCase() });
      toast.success("If the email exists, a reset link has been sent.");
      setForgotOpen(false);
    } catch { toast.error("Failed to send reset email"); }
  };

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md shadow-[var(--shadow-card)]">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-lg bg-primary text-primary-foreground grid place-items-center">
              <UtensilsCrossed size={18} />
            </div>
            <CardTitle className="text-2xl font-display">Meal Register</CardTitle>
          </div>
          <p className="text-sm text-muted-foreground">
            {mfaPending
              ? "Enter the 6-digit code from your authenticator app."
              : "Sign in to register meals, scan at the counter, or manage the day."}
          </p>
        </CardHeader>
        <CardContent>
          {mfaPending ? (
            <form onSubmit={submitMfa} className="space-y-4" data-testid="login-mfa-form">
              <div className="space-y-1.5">
                <Label htmlFor="mfa-code">Authenticator code</Label>
                <Input
                  id="mfa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  autoFocus
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  data-testid="login-mfa-input"
                  placeholder="123456"
                  aria-label="Authenticator or recovery code"
                />
              </div>
              <Button type="submit" className="w-full" disabled={loading} data-testid="login-mfa-submit">
                <ShieldCheck size={16} className="mr-2" /> {loading ? "Verifying..." : "Verify"}
              </Button>
            </form>
          ) : (
            <form onSubmit={submit} className="space-y-4" data-testid="login-form">
              <div className="space-y-1.5">
                <Label>Email or username</Label>
                <Input type="text" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} data-testid="login-email-input" placeholder="you@company.com" autoComplete="username webauthn" />
              </div>
              <div className="space-y-1.5">
                <Label>Password</Label>
                <Input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} data-testid="login-password-input" placeholder="••••••••" autoComplete="current-password" />
              </div>
              <Button type="submit" className="w-full" disabled={loading} data-testid="login-submit-button">
                <LogIn size={16} className="mr-2" /> {loading ? "Signing in..." : "Sign in"}
              </Button>
              {showPasskey && (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={loading}
                  onClick={submitPasskey}
                  data-testid="login-passkey-button"
                  aria-label="Sign in with fingerprint or Face ID"
                >
                  <Fingerprint size={16} className="mr-2" /> Sign in with passkey
                </Button>
              )}
              <div className="text-center text-xs">
                <button type="button" onClick={() => setForgotOpen((v) => !v)} className="text-muted-foreground hover:text-primary" data-testid="forgot-toggle">Forgot password?</button>
              </div>
              {forgotOpen && (
                <div className="space-y-2 border-t pt-3">
                  <Label>Reset by email</Label>
                  <div className="flex gap-2">
                    <Input type="email" value={forgotEmail} onChange={(e) => setForgotEmail(e.target.value)} placeholder="you@company.com" data-testid="forgot-email-input" />
                    <Button type="button" onClick={sendForgot} variant="outline" data-testid="forgot-send-button">Send</Button>
                  </div>
                </div>
              )}
            </form>
          )}

          {process.env.REACT_APP_SHOW_DEMO_CREDENTIALS === "true" && !mfaPending && (
            <div className="mt-6 border-t pt-4 text-xs text-muted-foreground space-y-1">
              <div className="font-medium text-foreground">Demo accounts</div>
              <div>admin@demo.com / Admin@123</div>
              <div>counter@demo.com / Counter@123</div>
              <div>alice@demo.com / Emp@12345 (also bob@, carol@, david@, eve@)</div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
