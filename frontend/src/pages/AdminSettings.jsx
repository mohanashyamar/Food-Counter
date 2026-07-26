import React, { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import client from "../lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Switch } from "../components/ui/switch";
import { Badge } from "../components/ui/badge";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "../components/ui/form";
import { Skeleton } from "../components/ui/skeleton";
import { toast } from "sonner";
import { KeyRound, Bell, Building2, Shield, Server, Mail, Save } from "lucide-react";

const emailSectionSchema = z.object({
  from_name: z.string().trim().min(1, "From name is required").max(120),
  from_email: z.string().trim().email("Enter a valid from email").max(254),
  sendgrid_sandbox: z.boolean(),
  sendgrid_api_key: z.string().max(256).optional().or(z.literal("")),
});

const pushSectionSchema = z.object({
  push_reminders_enabled: z.boolean(),
  push_reminder_lead_minutes: z.coerce.number().int().min(1).max(180),
  vapid_subject: z.string().trim().min(1, "Subject is required").max(256),
  vapid_private_key: z.string().max(4096).optional().or(z.literal("")),
});

const orgSectionSchema = z.object({
  business_tz: z.string().trim().min(1, "Timezone is required").max(64),
});

const securitySectionSchema = z.object({
  passkeys_enabled: z.boolean(),
});

const testEmailSchema = z.object({
  to: z.string().trim().email("Enter a valid email").max(254),
});

const secretSourceLabel = (fromDb, fromEnv) => {
  if (fromDb) return "stored in database";
  if (fromEnv) return "from host environment";
  return null;
};

export default function AdminSettings() {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [settings, setSettings] = useState(null);
  const [runtime, setRuntime] = useState(null);
  const [saving, setSaving] = useState("");

  const emailForm = useForm({
    resolver: zodResolver(emailSectionSchema),
    defaultValues: { from_name: "", from_email: "", sendgrid_sandbox: true, sendgrid_api_key: "" },
  });
  const pushForm = useForm({
    resolver: zodResolver(pushSectionSchema),
    defaultValues: {
      push_reminders_enabled: true,
      push_reminder_lead_minutes: 30,
      vapid_subject: "mailto:noreply@example.com",
      vapid_private_key: "",
    },
  });
  const orgForm = useForm({
    resolver: zodResolver(orgSectionSchema),
    defaultValues: { business_tz: "Asia/Kolkata" },
  });
  const securityForm = useForm({
    resolver: zodResolver(securitySectionSchema),
    defaultValues: { passkeys_enabled: false },
  });
  const testForm = useForm({
    resolver: zodResolver(testEmailSchema),
    defaultValues: { to: "" },
  });

  const applySettings = useCallback((data) => {
    setSettings(data);
    setLoadError("");
    emailForm.reset({
      from_name: data.from_name || "",
      from_email: data.from_email || "",
      sendgrid_sandbox: Boolean(data.sendgrid_sandbox),
      sendgrid_api_key: "",
    });
    pushForm.reset({
      push_reminders_enabled: Boolean(data.push_reminders_enabled),
      push_reminder_lead_minutes: data.push_reminder_lead_minutes || 30,
      vapid_subject: data.vapid_subject || "",
      vapid_private_key: "",
    });
    orgForm.reset({ business_tz: data.business_tz || "Asia/Kolkata" });
    securityForm.reset({ passkeys_enabled: Boolean(data.passkeys_enabled) });
  }, [emailForm, pushForm, orgForm, securityForm]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const [settingsRes, runtimeRes] = await Promise.all([
        client.get("/admin/settings"),
        client.get("/admin/settings/runtime"),
      ]);
      applySettings(settingsRes.data);
      setRuntime(runtimeRes.data);
    } catch (err) {
      setSettings(null);
      setLoadError(err?.response?.data?.detail || "Failed to load settings");
      toast.error(err?.response?.data?.detail || "Failed to load settings");
    } finally {
      setLoading(false);
    }
  }, [applySettings]);

  useEffect(() => {
    load();
  }, [load]);

  const patch = async (payload, section) => {
    setSaving(section);
    try {
      const { data } = await client.patch("/admin/settings", payload);
      applySettings(data);
      toast.success("Settings saved");
      return data;
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Save failed");
      return null;
    } finally {
      setSaving("");
    }
  };

  const handleSaveEmail = emailForm.handleSubmit(async (values) => {
    const payload = {
      from_name: values.from_name,
      from_email: values.from_email,
      sendgrid_sandbox: values.sendgrid_sandbox,
    };
    if (values.sendgrid_api_key?.trim()) {
      payload.sendgrid_api_key = values.sendgrid_api_key.trim();
    }
    await patch(payload, "email");
  });

  const handleClearSendgrid = async () => {
    if (!window.confirm("Clear the stored SendGrid API key?")) return;
    const data = await patch({ clear_sendgrid_key: true }, "email");
    if (data?.sendgrid_from_env) {
      toast.message("Database key cleared; host SENDGRID_API_KEY still applies until removed from the environment and the process is restarted.");
    }
  };

  const handleSavePush = pushForm.handleSubmit(async (values) => {
    const payload = {
      push_reminders_enabled: values.push_reminders_enabled,
      push_reminder_lead_minutes: values.push_reminder_lead_minutes,
      vapid_subject: values.vapid_subject,
    };
    if (values.vapid_private_key?.trim()) {
      payload.vapid_private_key = values.vapid_private_key.trim();
    }
    await patch(payload, "push");
  });

  const handleGenerateVapid = async () => {
    if (settings?.vapid_configured && !window.confirm("Generate new VAPID keys? Existing push subscriptions will stop working.")) {
      return;
    }
    setSaving("vapid");
    try {
      await client.post("/admin/settings/generate-vapid");
      toast.success("VAPID keys generated");
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not generate keys");
    } finally {
      setSaving("");
    }
  };

  const handleClearVapid = async () => {
    if (!window.confirm("Clear the stored VAPID private key?")) return;
    const data = await patch({ clear_vapid_private: true }, "push");
    if (data?.vapid_private_from_env) {
      toast.message("Database private key cleared; host VAPID_PRIVATE_KEY still applies until removed from the environment and the process is restarted.");
    }
  };

  const handleSaveOrg = orgForm.handleSubmit(async (values) => {
    await patch({ business_tz: values.business_tz }, "org");
  });

  const handleSaveSecurity = securityForm.handleSubmit(async (values) => {
    await patch({ passkeys_enabled: values.passkeys_enabled }, "security");
  });

  const handleTestEmail = testForm.handleSubmit(async (values) => {
    setSaving("test-email");
    try {
      await client.post("/admin/settings/test-email", { to: values.to });
      toast.success(`Test email queued to ${values.to}`);
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Test email failed");
    } finally {
      setSaving("");
    }
  });

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto px-4 lg:px-8 py-6 lg:py-10 space-y-6" data-testid="admin-settings-page" aria-busy="true" aria-label="Loading settings">
        <div>
          <Skeleton className="h-7 w-28" />
          <Skeleton className="h-4 w-64 mt-2" />
        </div>
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
        <Skeleton className="h-40 w-full rounded-lg" />
      </div>
    );
  }

  if (loadError || !settings) {
    return (
      <div className="max-w-3xl mx-auto px-4 lg:px-8 py-6 lg:py-10 space-y-4" data-testid="admin-settings-page">
        <h1 className="font-semibold">Settings</h1>
        <Card>
          <CardContent className="pt-6 space-y-3">
            <p className="text-sm text-destructive" role="alert">
              {loadError || "Settings could not be loaded."}
            </p>
            <Button type="button" variant="outline" onClick={load} data-testid="settings-reload">
              Retry
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const timezones = settings.common_timezones || ["Asia/Kolkata", "UTC"];
  if (settings.business_tz && !timezones.includes(settings.business_tz)) {
    timezones.unshift(settings.business_tz);
  }
  const sendgridSource = secretSourceLabel(settings.sendgrid_from_db, settings.sendgrid_from_env);
  const vapidPrivateSource = secretSourceLabel(settings.vapid_private_from_db, settings.vapid_private_from_env);

  return (
    <div className="max-w-3xl mx-auto px-4 lg:px-8 py-6 lg:py-10 space-y-6" data-testid="admin-settings-page">
      <div>
        <h1 className="font-semibold mb-2">Settings</h1>
        <p className="text-sm text-muted-foreground">
          Configure email, push, timezone, and passkeys. Platform secrets (JWT, Mongo, cookies) stay in the host environment.
          {settings.has_db_overrides ? " Some values are stored as database overrides and apply immediately without a restart." : null}
        </p>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><Mail size={16} /> Email</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="settings-sendgrid-status">
            {settings.sendgrid_configured ? (
              <>
                <Badge variant="success">Configured</Badge>
                <span className="font-mono text-sm">{settings.sendgrid_last4}</span>
                {sendgridSource ? (
                  <span className="text-xs text-muted-foreground">({sendgridSource})</span>
                ) : null}
              </>
            ) : (
              <Badge variant="outline">SendGrid API key not configured</Badge>
            )}
          </div>
          <Form {...emailForm}>
            <form onSubmit={handleSaveEmail} className="space-y-3">
              <FormField
                control={emailForm.control}
                name="from_name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>From name</FormLabel>
                    <FormControl><Input {...field} data-testid="settings-from-name" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={emailForm.control}
                name="from_email"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>From email</FormLabel>
                    <FormControl><Input type="email" {...field} data-testid="settings-from-email" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={emailForm.control}
                name="sendgrid_api_key"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>SendGrid API key</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        autoComplete="new-password"
                        placeholder={
                          settings.sendgrid_configured
                            ? `Configured (${settings.sendgrid_last4}) — paste to replace`
                            : "Paste SendGrid API key"
                        }
                        {...field}
                        data-testid="settings-sendgrid-key"
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      The full key is never shown. Leave blank to keep the existing key.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={emailForm.control}
                name="sendgrid_sandbox"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border px-3 py-2">
                    <FormLabel className="m-0">Sandbox mode</FormLabel>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} data-testid="settings-sendgrid-sandbox" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={saving === "email"} data-testid="settings-email-save">
                  <Save size={14} className="mr-1" /> {saving === "email" ? "Saving…" : "Save email"}
                </Button>
                <Button type="button" variant="outline" disabled={!settings.sendgrid_from_db || saving === "email"} onClick={handleClearSendgrid} data-testid="settings-sendgrid-clear">
                  Clear stored key
                </Button>
              </div>
            </form>
          </Form>
          <Form {...testForm}>
            <form onSubmit={handleTestEmail} className="flex flex-wrap items-end gap-2 border-t pt-4">
              <FormField
                control={testForm.control}
                name="to"
                render={({ field }) => (
                  <FormItem className="flex-1 min-w-[200px]">
                    <FormLabel>Test email to</FormLabel>
                    <FormControl><Input type="email" {...field} data-testid="settings-test-email-to" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" variant="outline" disabled={saving === "test-email" || !settings.sendgrid_configured} data-testid="settings-test-email">
                {saving === "test-email" ? "Sending…" : "Send test"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><Bell size={16} /> Push notifications</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2 text-sm mb-3" data-testid="settings-vapid-status">
            {settings.vapid_configured ? (
              <>
                <Badge variant="success">VAPID configured</Badge>
                <span className="font-mono text-sm">private {settings.vapid_private_last4}</span>
                {vapidPrivateSource ? (
                  <span className="text-xs text-muted-foreground">({vapidPrivateSource})</span>
                ) : null}
              </>
            ) : (
              <Badge variant="outline">VAPID keys not configured</Badge>
            )}
          </div>
          {settings.vapid_public_key ? (
            <div className="mb-3 space-y-1">
              <Label>VAPID public key</Label>
              <Input readOnly value={settings.vapid_public_key} data-testid="settings-vapid-public" />
            </div>
          ) : null}
          <Form {...pushForm}>
            <form onSubmit={handleSavePush} className="space-y-3">
              <FormField
                control={pushForm.control}
                name="push_reminders_enabled"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border px-3 py-2">
                    <FormLabel className="m-0">Enable cutoff reminders</FormLabel>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} data-testid="settings-push-reminders" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <FormField
                control={pushForm.control}
                name="push_reminder_lead_minutes"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Lead minutes before cutoff</FormLabel>
                    <FormControl><Input type="number" min={1} max={180} {...field} data-testid="settings-push-lead" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={pushForm.control}
                name="vapid_subject"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>VAPID subject (mailto:…)</FormLabel>
                    <FormControl><Input {...field} data-testid="settings-vapid-subject" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={pushForm.control}
                name="vapid_private_key"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>VAPID private key</FormLabel>
                    <FormControl>
                      <Input
                        type="password"
                        autoComplete="new-password"
                        placeholder={
                          settings.vapid_private_last4
                            ? `Configured (${settings.vapid_private_last4}) — paste to replace`
                            : "PEM private key"
                        }
                        {...field}
                        data-testid="settings-vapid-private"
                      />
                    </FormControl>
                    <p className="text-xs text-muted-foreground">
                      The full private key is never shown. Leave blank to keep the existing key.
                    </p>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={saving === "push"} data-testid="settings-push-save">
                  <Save size={14} className="mr-1" /> {saving === "push" ? "Saving…" : "Save push"}
                </Button>
                <Button type="button" variant="outline" disabled={saving === "vapid"} onClick={handleGenerateVapid} data-testid="settings-vapid-generate">
                  <KeyRound size={14} className="mr-1" /> {saving === "vapid" ? "Generating…" : "Generate keys"}
                </Button>
                <Button type="button" variant="outline" disabled={!settings.vapid_private_from_db || saving === "push"} onClick={handleClearVapid} data-testid="settings-vapid-clear">
                  Clear stored private key
                </Button>
              </div>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><Building2 size={16} /> Organization</CardTitle>
        </CardHeader>
        <CardContent>
          <Form {...orgForm}>
            <form onSubmit={handleSaveOrg} className="space-y-3">
              <FormField
                control={orgForm.control}
                name="business_tz"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Business timezone</FormLabel>
                    <FormControl>
                      <select
                        className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                        {...field}
                        data-testid="settings-business-tz"
                      >
                        {timezones.map((tz) => (
                          <option key={tz} value={tz}>{tz}</option>
                        ))}
                      </select>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <Button type="submit" disabled={saving === "org"} data-testid="settings-org-save">
                <Save size={14} className="mr-1" /> {saving === "org" ? "Saving…" : "Save timezone"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><Shield size={16} /> Security</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-muted-foreground">
            Passkeys unlock fingerprint / Face ID sign-in on phones and tablets. Requires HTTPS (or localhost). Relying party is derived from the app URL below.
          </p>
          <div className="space-y-1">
            <Label>App base URL (read-only)</Label>
            <Input readOnly value={settings.app_base_url || ""} data-testid="settings-app-base-url" />
          </div>
          <Form {...securityForm}>
            <form onSubmit={handleSaveSecurity} className="space-y-3">
              <FormField
                control={securityForm.control}
                name="passkeys_enabled"
                render={({ field }) => (
                  <FormItem className="flex items-center justify-between rounded-lg border px-3 py-2">
                    <FormLabel className="m-0">Enable passkeys</FormLabel>
                    <FormControl>
                      <Switch checked={field.value} onCheckedChange={field.onChange} data-testid="settings-passkeys-enabled" />
                    </FormControl>
                  </FormItem>
                )}
              />
              <Button type="submit" disabled={saving === "security"} data-testid="settings-security-save">
                <Save size={14} className="mr-1" /> {saving === "security" ? "Saving…" : "Save security"}
              </Button>
            </form>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center gap-2"><Server size={16} /> Deploy (read-only)</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm sm:grid-cols-2" data-testid="settings-runtime">
          <div><span className="text-muted-foreground">Environment</span><div>{runtime?.environment || "—"}</div></div>
          <div><span className="text-muted-foreground">Cookie secure</span><div>{runtime?.cookie_secure ? "true" : "false"}</div></div>
          <div><span className="text-muted-foreground">Trust proxy</span><div>{runtime?.trust_proxy ? "true" : "false"}</div></div>
          <div><span className="text-muted-foreground">Session TTL (min)</span><div>{runtime?.session_ttl_minutes ?? "—"}</div></div>
          <div className="sm:col-span-2"><span className="text-muted-foreground">CORS origins</span><div className="break-all">{runtime?.cors_origins || "—"}</div></div>
        </CardContent>
      </Card>
    </div>
  );
}
