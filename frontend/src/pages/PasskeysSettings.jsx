import React, { useCallback, useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Fingerprint, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import client from "../lib/api";
import { isWebAuthnSupported } from "../lib/webauthn";

export default function PasskeysSettings() {
  const { user, enrollPasskey, listPasskeys, revokePasskey } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creds, setCreds] = useState([]);
  const [deviceLabel, setDeviceLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const isCounter = user?.role === "counter";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data: status } = await client.get("/auth/webauthn/status");
      setEnabled(Boolean(status.enabled));
      if (status.enabled) {
        const list = await listPasskeys();
        setCreds(list);
      } else {
        setCreds([]);
      }
    } catch {
      setEnabled(false);
      setCreds([]);
    } finally {
      setLoading(false);
    }
  }, [listPasskeys]);

  useEffect(() => {
    load();
  }, [load]);

  const handleEnroll = async (e) => {
    e.preventDefault();
    const label = deviceLabel.trim();
    if (!label) return toast.error("Enter a device label");
    setBusy(true);
    try {
      await enrollPasskey(label);
      toast.success("Passkey added");
      setDeviceLabel("");
      await load();
    } catch (err) {
      if (err?.name === "NotAllowedError") toast.message("Cancelled");
      else toast.error(err?.response?.data?.detail || err?.message || "Enrollment failed");
    } finally {
      setBusy(false);
    }
  };

  const handleRevoke = async (id, label) => {
    if (!window.confirm(`Remove passkey “${label}”?`)) return;
    setBusy(true);
    try {
      await revokePasskey(id);
      toast.success("Passkey removed");
      await load();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not remove passkey");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-6 lg:max-w-xl lg:py-10" data-testid="passkeys-settings-page">
      <h1 className="text-2xl font-display font-semibold mb-1">Passkeys</h1>
      <p className="text-sm text-muted-foreground mb-6">
        Sign in with fingerprint or Face ID after you enroll a device. Email and password always remain available.
      </p>

      {loading ? (
        <div className="flex items-center text-muted-foreground text-sm">
          <Loader2 className="animate-spin mr-2" size={16} /> Loading…
        </div>
      ) : !enabled ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Passkeys are not enabled on this server yet. An admin must set <code className="text-xs">WEBAUTHN_ENABLED=true</code> with HTTPS
            (or localhost) and matching RP ID / origin.
          </CardContent>
        </Card>
      ) : !isWebAuthnSupported() ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            This browser does not support WebAuthn / passkeys.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {isCounter && (
            <div className="rounded-lg border border-amber-300/60 bg-amber-50 dark:bg-amber-950/30 p-3 text-sm" data-testid="passkey-shared-device-warning">
              Only enroll on a <strong>personal</strong> device. Do not add a passkey on a shared counter tablet — anyone with the device biometric could unlock your account.
            </div>
          )}

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Your passkeys</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {creds.length === 0 ? (
                <p className="text-sm text-muted-foreground">No passkeys yet.</p>
              ) : (
                creds.map((c) => (
                  <div
                    key={c.id}
                    className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2"
                    data-testid={`passkey-row-${c.id}`}
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium truncate flex items-center gap-2">
                        <Fingerprint size={14} /> {c.device_label}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        Added {c.created_at ? new Date(c.created_at).toLocaleString() : "—"}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleRevoke(c.id, c.device_label)}
                      data-testid={`passkey-revoke-${c.id}`}
                      aria-label={`Remove passkey ${c.device_label}`}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Add this device</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleEnroll} className="space-y-3">
                <div className="space-y-1.5">
                  <Label htmlFor="new-passkey-label">Device label</Label>
                  <Input
                    id="new-passkey-label"
                    value={deviceLabel}
                    onChange={(e) => setDeviceLabel(e.target.value)}
                    placeholder="My phone"
                    maxLength={64}
                    required
                    data-testid="passkey-settings-label"
                  />
                </div>
                <Button type="submit" disabled={busy || creds.length >= 5} data-testid="passkey-settings-enroll">
                  {busy ? <Loader2 className="animate-spin mr-2" size={16} /> : <Fingerprint size={16} className="mr-2" />}
                  {busy ? "Waiting for biometric…" : "Create passkey"}
                </Button>
                {creds.length >= 5 && (
                  <p className="text-xs text-muted-foreground">Maximum of 5 passkeys reached. Remove one to add another.</p>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
