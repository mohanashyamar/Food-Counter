import React, { useEffect, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";
import { resetPasswordSchema } from "../lib/schemas/auth";
import { resolvePostAuthPath } from "../lib/roleHome";

export default function ResetPasswordPage() {
  const [sp] = useSearchParams();
  const [token, setToken] = useState(sp.get("token") || "");
  const [loading, setLoading] = useState(false);
  const { resetPassword } = useAuth();
  const nav = useNavigate();
  const form = useForm({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { new_password: "", confirm: "" },
  });

  useEffect(() => {
    const t = sp.get("token") || "";
    if (t) {
      setToken(t);
      window.history.replaceState({}, "", "/reset-password");
    }
  }, [sp]);

  const submit = form.handleSubmit(async (values) => {
    setLoading(true);
    try {
      const data = await resetPassword(token, values.new_password);
      toast.success("Password updated");
      const path = resolvePostAuthPath(data);
      nav(path || "/login", { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Reset failed");
    } finally {
      setLoading(false);
    }
  });

  return (
    <div className="min-h-dvh header-wash flex items-center justify-center px-4 py-10">
      <Card className="w-full max-w-md">
        <CardHeader><CardTitle>Reset password</CardTitle></CardHeader>
        <CardContent>
          <Form {...form}>
            <form onSubmit={submit} className="space-y-4">
              <FormField control={form.control} name="new_password" render={({ field }) => (
                <FormItem>
                  <FormLabel>New password</FormLabel>
                  <FormControl><Input {...field} type="password" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="confirm" render={({ field }) => (
                <FormItem>
                  <FormLabel>Confirm</FormLabel>
                  <FormControl><Input {...field} type="password" /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <Button className="w-full" disabled={loading || !token}>{loading ? "Saving..." : "Update password"}</Button>
            </form>
          </Form>
        </CardContent>
      </Card>
    </div>
  );
}
