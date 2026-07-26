import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { firstLoginSchema } from "../lib/schemas/auth";
import { KeyRound } from "lucide-react";
import { resolvePostAuthPath } from "../lib/roleHome";

export default function FirstLoginPage() {
  const { firstLogin, user } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  const [loading, setLoading] = useState(false);
  const form = useForm({
    resolver: zodResolver(firstLoginSchema),
    defaultValues: {
      email: loc.state?.email || user?.email || "",
      temp_password: "",
      new_password: "",
      confirm: "",
    },
  });

  const submit = form.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const data = await firstLogin(values.email, values.temp_password, values.new_password);
      toast.success("Password set. You're in.");
      const path = resolvePostAuthPath(data);
      nav(path || "/login", {
        replace: true,
        state: path ? undefined : { email: values.email },
      });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Reset failed");
    } finally {
      setLoading(false);
    }
  });

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader>
          <div className="flex items-center gap-2">
            <div className="h-9 w-9 rounded-sm bg-primary text-primary-foreground grid place-items-center"><KeyRound size={18} /></div>
            <CardTitle className="text-xl font-display">Set your password</CardTitle>
          </div>
          <p className="text-sm text-muted-foreground">You&apos;re using a temporary password. Please set a new one to continue (8+ characters, letters and numbers).</p>
        </CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={submit} className="space-y-4" data-testid="first-login-form">
              <FormField control={form.control} name="email" render={({ field }) => (
                <FormItem>
                  <FormLabel>Email</FormLabel>
                  <FormControl><Input {...field} type="email" data-testid="first-login-email" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="temp_password" render={({ field }) => (
                <FormItem>
                  <FormLabel>Temporary password</FormLabel>
                  <FormControl><Input {...field} type="password" data-testid="first-login-temp" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="new_password" render={({ field }) => (
                <FormItem>
                  <FormLabel>New password</FormLabel>
                  <FormControl><Input {...field} type="password" data-testid="first-login-new" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="confirm" render={({ field }) => (
                <FormItem>
                  <FormLabel>Confirm new password</FormLabel>
                  <FormControl><Input {...field} type="password" data-testid="first-login-confirm" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <Button className="w-full" disabled={loading} data-testid="first-login-submit">{loading ? "Saving..." : "Set password"}</Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
