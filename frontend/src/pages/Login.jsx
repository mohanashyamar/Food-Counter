import React, { useEffect, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader } from "../components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import client from "../lib/api";
import { LogIn, ShieldCheck, Fingerprint } from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { getPasskeyHintEmail, isSecureWebAuthnContext, isWebAuthnSupported } from "../lib/webauthn";
import { forgotPasswordSchema, loginSchema, mfaCodeSchema } from "../lib/schemas/auth";
import { enterMotion } from "../lib/motion";

export default function LoginPage() {
  const preferReduced = useReducedMotion();
  const { login, loginWithPasskey, verifyMfa } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [mfaPending, setMfaPending] = useState(false);
  const [passkeysEnabled, setPasskeysEnabled] = useState(false);
  const secureContext = isSecureWebAuthnContext();
  const showPasskey = passkeysEnabled && isWebAuthnSupported();
  const panelMotion = preferReduced
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : enterMotion;

  const loginForm = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: getPasskeyHintEmail() || "", password: "" },
  });
  const mfaForm = useForm({
    resolver: zodResolver(mfaCodeSchema),
    defaultValues: { code: "" },
  });
  const forgotForm = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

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

  const goHome = (data, emailHint) => {
    if (data.must_complete_setup) {
      nav("/setup", { replace: true });
      return;
    }
    if (data.must_reset_password) {
      nav("/first-login", { state: { email: (emailHint || "").trim().toLowerCase() } });
      return;
    }
    const roleHome = data.role === "admin" ? "/admin" : data.role === "counter" ? "/counter" : "/me/today";
    const fromPath = typeof loc.state?.from === "string" ? loc.state.from.split("?")[0] : "";
    const allowedHomes = new Set([
      "/admin", "/admin/settings", "/counter", "/collect",
      "/me/today", "/me/upcoming", "/me/scan", "/me/history", "/me/security",
    ]);
    nav(allowedHomes.has(fromPath) ? fromPath : roleHome, { replace: true });
  };

  const submitLogin = loginForm.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const email = values.email.trim().toLowerCase();
      const data = await login(email, values.password);
      if (data.mfa_required) {
        setMfaPending(true);
        toast.message("Enter your authenticator code");
        return;
      }
      toast.success(`Welcome, ${data.name}`);
      goHome(data, email);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Login failed");
    } finally {
      setLoading(false);
    }
  });

  const submitPasskey = async () => {
    const normalized = loginForm.getValues("email").trim().toLowerCase();
    if (!normalized.includes("@")) {
      loginForm.setError("email", { message: "Enter your email to sign in with a passkey" });
      return;
    }
    if (!isSecureWebAuthnContext()) {
      toast.error("Biometrics need HTTPS. Use the LAN HTTPS URL (port 3443), not plain HTTP.");
      return;
    }
    setLoading(true);
    try {
      const data = await loginWithPasskey(normalized);
      toast.success(`Welcome, ${data.name}`);
      goHome(data, normalized);
    } catch (err) {
      if (err?.name === "NotAllowedError") {
        toast.message(
          secureContext
            ? "Passkey sign-in cancelled"
            : "Biometrics blocked — open the site over HTTPS with a trusted certificate",
        );
      } else {
        toast.error(err?.response?.data?.detail || err?.message || "Passkey sign-in failed");
      }
    } finally {
      setLoading(false);
    }
  };

  const submitMfa = mfaForm.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const data = await verifyMfa(values.code.trim());
      toast.success(`Welcome, ${data.name}`);
      goHome(data, loginForm.getValues("email"));
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Invalid MFA code");
    } finally {
      setLoading(false);
    }
  });

  const sendForgot = forgotForm.handleSubmit(async (values) => {
    try {
      await client.post("/auth/forgot-password", { email: values.email });
      toast.success("If the email exists, a reset link has been sent.");
      setForgotOpen(false);
      forgotForm.reset();
    } catch {
      toast.error("Failed to send reset email");
    }
  });

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-2">
          <div className="flex items-center gap-3">
            <BrandMark size={40} />
            <h1 className="font-semibold tracking-tight">Meal Register</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            {mfaPending
              ? "Enter the 6-digit code from your authenticator app."
              : "Sign in to register meals, scan at the counter, or manage the day."}
          </p>
        </CardHeader>
        <CardContent>
          <AnimatePresence mode="wait">
            {mfaPending ? (
              <motion.div key="mfa" {...panelMotion}>
                <Form {...mfaForm}>
                  <form onSubmit={submitMfa} className="space-y-4" data-testid="login-mfa-form">
                    <FormField
                      control={mfaForm.control}
                      name="code"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Authenticator code</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              id="mfa-code"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={64}
                              autoFocus
                              data-testid="login-mfa-input"
                              placeholder="123456"
                              aria-label="Authenticator or recovery code"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button type="submit" className="w-full" disabled={loading} data-testid="login-mfa-submit">
                      <ShieldCheck size={16} className="mr-2" /> {loading ? "Verifying..." : "Verify"}
                    </Button>
                  </form>
                </Form>
              </motion.div>
            ) : (
              <motion.div key="login" {...panelMotion}>
                <Form {...loginForm}>
                  <form onSubmit={submitLogin} className="space-y-4" data-testid="login-form">
                    <FormField
                      control={loginForm.control}
                      name="email"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Email or username</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              type="text"
                              autoFocus
                              data-testid="login-email-input"
                              placeholder="you@company.com"
                              autoComplete="username webauthn"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={loginForm.control}
                      name="password"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Password</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              type="password"
                              data-testid="login-password-input"
                              placeholder="••••••••"
                              autoComplete="current-password"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button type="submit" className="w-full" disabled={loading} data-testid="login-submit-button">
                      <LogIn size={16} className="mr-2" /> {loading ? "Signing in..." : "Sign in"}
                    </Button>
                    {showPasskey && !secureContext && (
                      <div className="signal-banner signal-banner-exception p-3 text-sm" data-testid="login-passkey-https-required">
                        Biometric sign-in needs a trusted HTTPS page. Open{" "}
                        <span className="font-medium text-foreground">https://&lt;pc-ip&gt;.nip.io:3443</span>
                        {" "}(LAN HTTPS gateway), not HTTP :3010.
                      </div>
                    )}
                    {showPasskey && (
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full"
                        disabled={loading || !secureContext}
                        onClick={submitPasskey}
                        data-testid="login-passkey-button"
                        aria-label="Sign in with fingerprint or Face ID"
                      >
                        <Fingerprint size={16} className="mr-2" /> Sign in with fingerprint / Face ID
                      </Button>
                    )}
                    <div className="text-center text-xs">
                      <button type="button" onClick={() => setForgotOpen((v) => !v)} className="text-muted-foreground hover:text-primary" data-testid="forgot-toggle">Forgot password?</button>
                    </div>
                    <AnimatePresence>
                      {forgotOpen && (
                        <motion.div key="forgot" {...panelMotion}>
                          <Form {...forgotForm}>
                            <div className="space-y-2 border-t pt-3">
                              <FormField
                                control={forgotForm.control}
                                name="email"
                                render={({ field }) => (
                                  <FormItem>
                                    <FormLabel>Reset by email</FormLabel>
                                    <div className="flex gap-2">
                                      <FormControl>
                                        <Input {...field} type="email" placeholder="you@company.com" data-testid="forgot-email-input" />
                                      </FormControl>
                                      <Button type="button" onClick={sendForgot} variant="outline" data-testid="forgot-send-button">Send</Button>
                                    </div>
                                    <FormMessage />
                                  </FormItem>
                                )}
                              />
                            </div>
                          </Form>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </form>
                </Form>
              </motion.div>
            )}
          </AnimatePresence>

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
