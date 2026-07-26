import React, { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { completeSetupSchema } from "../lib/schemas/auth";
import { ShieldCheck } from "lucide-react";
import { resolvePostAuthPath } from "../lib/roleHome";

export default function CompleteSetupPage() {
  const { user, bootstrapped, loading: authLoading, completeSetup, logout } = useAuth();
  const nav = useNavigate();
  const [loading, setLoading] = useState(false);
  const form = useForm({
    resolver: zodResolver(completeSetupSchema),
    defaultValues: {
      name: "",
      email: "",
      new_password: "",
      confirm: "",
    },
  });

  useEffect(() => {
    if (user?.name && user.name !== "Provisional Admin") {
      form.setValue("name", user.name);
    }
  }, [user?.name, form]);

  if (!bootstrapped || authLoading) {
    return <div className="min-h-dvh grid place-items-center text-sm text-muted-foreground">Loading…</div>;
  }
  if (!user) return <Navigate to="/login" replace />;
  if (!user.must_complete_setup) return <Navigate to="/" replace />;

  const submit = form.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const data = await completeSetup({
        email: values.email,
        new_password: values.new_password,
        name: (values.name || "").trim() || undefined,
      });
      toast.success(
        data.mfa_enrollment_required
          ? "Admin account ready — set up authenticator MFA next"
          : "Admin account ready",
      );
      const path = resolvePostAuthPath(data);
      nav(path || "/login", { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Setup failed — sign in with admin / admin and try again");
    } finally {
      setLoading(false);
    }
  });

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-sm bg-primary text-primary-foreground grid place-items-center">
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
          <Form {...form}>
            <form onSubmit={submit} className="space-y-4" data-testid="complete-setup-form">
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Display name</FormLabel>
                    <FormControl>
                      <Input {...field} id="setup-name" placeholder="Site Admin" autoComplete="name" data-testid="setup-name-input" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Work email</FormLabel>
                    <FormControl>
                      <Input {...field} id="setup-email" type="email" autoFocus placeholder="you@company.com" autoComplete="username" data-testid="setup-email-input" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="new_password"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>New password</FormLabel>
                    <FormControl>
                      <Input {...field} id="setup-password" type="password" autoComplete="new-password" data-testid="setup-password-input" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="confirm"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Confirm password</FormLabel>
                    <FormControl>
                      <Input {...field} id="setup-confirm" type="password" autoComplete="new-password" data-testid="setup-confirm-input" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button className="w-full" disabled={loading} data-testid="setup-submit">
                {loading ? "Saving…" : "Finish setup"}
              </Button>
              <Button type="button" variant="ghost" className="w-full" onClick={logout} data-testid="setup-cancel">
                Sign out
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
