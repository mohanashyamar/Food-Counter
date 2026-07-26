import React, { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import QRCode from "react-qr-code";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader } from "../components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import client from "../lib/api";
import { LogIn, ShieldCheck, Fingerprint, Copy, Check } from "lucide-react";
import { BrandMark } from "../components/BrandMark";
import { getPasskeyHintEmail, isSecureWebAuthnContext, isWebAuthnSupported } from "../lib/webauthn";
import { forgotPasswordSchema, loginSchema, mfaCodeSchema } from "../lib/schemas/auth";
import { enterMotion } from "../lib/motion";
import { resolvePostAuthPath, roleHome } from "../lib/roleHome";
import { PwaInstallBanner } from "../components/PwaInstallBanner";

export default function LoginPage() {
  const preferReduced = useReducedMotion();
  const {
    user,
    bootstrapped,
    login,
    loginWithPasskey,
    verifyMfa,
    beginMfaEnroll,
    confirmMfaEnroll,
    requestMfaResetEmail,
  } = useAuth();
  const nav = useNavigate();
  const loc = useLocation();
  const enrollStartedRef = useRef(false);
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [mfaPending, setMfaPending] = useState(false);
  const [enrollPending, setEnrollPending] = useState(false);
  const [enrollSecret, setEnrollSecret] = useState("");
  const [enrollOtpauth, setEnrollOtpauth] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [codesCopied, setCodesCopied] = useState(false);
  const [recoverySaved, setRecoverySaved] = useState(false);
  const [forgotMfaSending, setForgotMfaSending] = useState(false);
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
  const enrollForm = useForm({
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

  const startEnroll = useCallback(async () => {
    if (enrollStartedRef.current) return;
    enrollStartedRef.current = true;
    setLoading(true);
    try {
      const data = await beginMfaEnroll();
      setEnrollSecret(data.secret || "");
      setEnrollOtpauth(data.otpauth_url || "");
      setEnrollPending(true);
      setMfaPending(false);
      enrollForm.reset({ code: "" });
      toast.message("Scan the QR code with your authenticator app");
    } catch (err) {
      enrollStartedRef.current = false;
      toast.error(err?.response?.data?.detail || "Could not start MFA enrollment");
    } finally {
      setLoading(false);
    }
  }, [beginMfaEnroll, enrollForm.reset]);

  useEffect(() => {
    if (!bootstrapped || !user) return;
    if (user.must_complete_setup || user.must_reset_password) return;
    if (recoveryCodes) return;
    if (user.mfa_enrollment_required && !enrollPending) {
      startEnroll();
      return;
    }
    if (user.mfa_required && !mfaPending && !enrollPending) {
      setMfaPending(true);
    }
  }, [
    bootstrapped,
    user,
    enrollPending,
    mfaPending,
    recoveryCodes,
    startEnroll,
  ]);

  const goHome = (data, emailHint) => {
    const path = resolvePostAuthPath(data, {
      fromPath: typeof loc.state?.from === "string" ? loc.state.from : "",
    });
    if (data.must_reset_password) {
      nav("/first-login", { state: { email: (emailHint || "").trim().toLowerCase() }, replace: true });
      return;
    }
    if (path === null) {
      if (data.mfa_enrollment_required) {
        startEnroll();
        return;
      }
      if (data.mfa_required) {
        setMfaPending(true);
        toast.message("Enter your authenticator code");
      }
      return;
    }
    nav(path, { replace: true });
  };

  const submitLogin = loginForm.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const email = values.email.trim().toLowerCase();
      const data = await login(email, values.password);
      if (data.must_complete_setup) {
        nav("/setup", { replace: true });
        return;
      }
      if (data.must_reset_password) {
        nav("/first-login", { state: { email }, replace: true });
        return;
      }
      if (data.mfa_enrollment_required) {
        await startEnroll();
        return;
      }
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
      if (data.must_complete_setup) {
        nav("/setup", { replace: true });
        return;
      }
      if (data.must_reset_password) {
        nav("/first-login", { state: { email: normalized }, replace: true });
        return;
      }
      if (data.mfa_enrollment_required) {
        await startEnroll();
        return;
      }
      if (data.mfa_required) {
        setMfaPending(true);
        toast.message("Enter your authenticator code");
        return;
      }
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

  const submitEnroll = enrollForm.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const data = await confirmMfaEnroll(values.code.trim());
      setRecoveryCodes(Array.isArray(data.recovery_codes) ? data.recovery_codes : []);
      setRecoverySaved(false);
      setCodesCopied(false);
      setEnrollPending(false);
      toast.success("Authenticator MFA enabled");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Invalid MFA code");
    } finally {
      setLoading(false);
    }
  });

  const handleCopyRecoveryCodes = async () => {
    if (!recoveryCodes?.length) return;
    try {
      await navigator.clipboard.writeText(recoveryCodes.join("\n"));
      setCodesCopied(true);
      toast.success("Recovery codes copied");
    } catch {
      toast.error("Could not copy — save the codes manually");
    }
  };

  const handleFinishRecovery = () => {
    if (!recoverySaved) {
      toast.error("Confirm you saved the recovery codes before continuing");
      return;
    }
    nav(roleHome(user?.role || "admin"), { replace: true });
  };

  const handleForgotMfa = async () => {
    const email = (user?.email || loginForm.getValues("email") || "").trim().toLowerCase();
    if (!email.includes("@")) {
      toast.error("Enter your admin email, then request an authenticator reset");
      return;
    }
    setForgotMfaSending(true);
    try {
      await requestMfaResetEmail(email);
      toast.success("If MFA is enabled for that admin, a reset link has been sent.");
    } catch {
      toast.error("Failed to send authenticator reset email");
    } finally {
      setForgotMfaSending(false);
    }
  };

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

  const subtitle = recoveryCodes
    ? "Store these recovery codes somewhere safe. Each code works once if you lose your authenticator."
    : enrollPending
      ? "Scan the QR code, then enter the 6-digit code from your authenticator app."
      : mfaPending
        ? "Enter the 6-digit code from your authenticator app."
        : "Sign in to register meals, scan at the counter, or manage the day.";

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3">
          <BrandMark size={24} />
          <h1 className="font-semibold tracking-tight">Meal Register</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </CardHeader>
        <CardContent>
          <AnimatePresence mode="wait">
            {recoveryCodes ? (
              <motion.div key="recovery" {...panelMotion} className="space-y-4" data-testid="login-mfa-recovery">
                <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
                  {recoveryCodes.map((code) => (
                    <li key={code} className="rounded-md border bg-muted/40 px-2 py-1.5 text-center">
                      {code}
                    </li>
                  ))}
                </ul>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={handleCopyRecoveryCodes}
                  data-testid="login-mfa-copy-recovery"
                  aria-label="Copy recovery codes"
                >
                  {codesCopied ? <Check size={16} className="mr-2" /> : <Copy size={16} className="mr-2" />}
                  {codesCopied ? "Copied" : "Copy codes"}
                </Button>
                <label className="flex items-start gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={recoverySaved}
                    onChange={(e) => setRecoverySaved(e.target.checked)}
                    data-testid="login-mfa-recovery-ack"
                  />
                  <span>I saved these recovery codes somewhere safe</span>
                </label>
                <Button
                  type="button"
                  className="w-full"
                  onClick={handleFinishRecovery}
                  disabled={!recoverySaved}
                  data-testid="login-mfa-finish"
                >
                  Continue to admin
                </Button>
              </motion.div>
            ) : enrollPending ? (
              <motion.div key="enroll" {...panelMotion} className="space-y-4" data-testid="login-mfa-enroll">
                {enrollOtpauth ? (
                  <div className="flex justify-center rounded-md border bg-white p-4">
                    <QRCode value={enrollOtpauth} size={180} level="M" aria-label="MFA enrollment QR code" />
                  </div>
                ) : null}
                {enrollSecret ? (
                  <p className="break-all text-center font-mono text-xs text-muted-foreground" data-testid="login-mfa-secret">
                    Manual key: {enrollSecret}
                  </p>
                ) : null}
                <Form {...enrollForm}>
                  <form onSubmit={submitEnroll} className="space-y-4">
                    <FormField
                      control={enrollForm.control}
                      name="code"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Authenticator code</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              id="mfa-enroll-code"
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              maxLength={64}
                              autoFocus
                              data-testid="login-mfa-enroll-input"
                              placeholder="123456"
                              aria-label="Authenticator code to confirm MFA enrollment"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <Button type="submit" className="w-full" disabled={loading} data-testid="login-mfa-enroll-submit">
                      <ShieldCheck size={16} className="mr-2" /> {loading ? "Confirming..." : "Enable MFA"}
                    </Button>
                  </form>
                </Form>
              </motion.div>
            ) : mfaPending ? (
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
                <div className="mt-3 text-center text-xs">
                  <button
                    type="button"
                    onClick={handleForgotMfa}
                    disabled={forgotMfaSending}
                    className="text-muted-foreground hover:text-primary"
                    data-testid="forgot-mfa-button"
                  >
                    {forgotMfaSending ? "Sending…" : "Lost authenticator? Email a reset link"}
                  </button>
                </div>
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

          {!mfaPending && !enrollPending && !recoveryCodes && (
            <PwaInstallBanner compact className="mt-4" />
          )}

          {process.env.REACT_APP_SHOW_DEMO_CREDENTIALS === "true" && !mfaPending && !enrollPending && !recoveryCodes && (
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
