import React, { useEffect, useRef, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { Skeleton } from "../components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../components/ui/alert-dialog";
import { Fingerprint, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import { isWebAuthnSupported } from "../lib/webauthn";
import { useWebauthnCredentials, useWebauthnStatus, useInvalidateWebauthn } from "../hooks/use-webauthn-status";

/** Max wait for OS biometric prompt before surfacing a timeout message. */
const PASSKEY_WAIT_TIMEOUT_MS = 60_000;

export default function PasskeysSettings() {
  const { user, enrollPasskey, revokePasskey, regenerateMfaRecoveryCodes } = useAuth();
  const [deviceLabel, setDeviceLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState(null);
  const [recoverySaved, setRecoverySaved] = useState(false);
  const abortRef = useRef(null);
  const isCounter = user?.role === "counter";
  const isAdmin = user?.role === "admin";
  const { data: status, isLoading: statusLoading } = useWebauthnStatus();
  const enabled = Boolean(status?.enabled);
  const { data: creds = [], isLoading: credsLoading } = useWebauthnCredentials(enabled);
  const invalidateWebauthn = useInvalidateWebauthn();
  const loading = statusLoading || (enabled && credsLoading);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const handleCancelEnroll = () => {
    abortRef.current?.abort();
    setEnrolling(false);
    setBusy(false);
    toast.message("Passkey setup cancelled");
  };

  const handleEnroll = async (e) => {
    e.preventDefault();
    const label = deviceLabel.trim();
    if (!label) return toast.error("Enter a device label");
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), PASSKEY_WAIT_TIMEOUT_MS);
    setBusy(true);
    setEnrolling(true);
    try {
      await enrollPasskey(label, { signal: controller.signal });
      toast.success("Passkey added");
      setDeviceLabel("");
      invalidateWebauthn();
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        toast.message("Passkey setup timed out or was cancelled. Try again when ready.");
      } else if (err?.name === "NotAllowedError") {
        toast.message("Cancelled");
      } else {
        toast.error(err?.response?.data?.detail || err?.message || "Enrollment failed");
      }
    } finally {
      clearTimeout(timeoutId);
      abortRef.current = null;
      setEnrolling(false);
      setBusy(false);
    }
  };

  const handleRevoke = async () => {
    if (!revokeTarget) return;
    setBusy(true);
    try {
      await revokePasskey(revokeTarget.id);
      toast.success("Passkey removed");
      setRevokeTarget(null);
      invalidateWebauthn();
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not remove passkey");
    } finally {
      setBusy(false);
    }
  };

  const handleRegenRecovery = async () => {
    setBusy(true);
    try {
      const data = await regenerateMfaRecoveryCodes();
      setRecoveryCodes(Array.isArray(data.recovery_codes) ? data.recovery_codes : []);
      setRecoverySaved(false);
      toast.success("New recovery codes generated — save them now");
    } catch (err) {
      toast.error(err?.response?.data?.detail || "Could not regenerate recovery codes");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-6 lg:max-w-xl lg:py-10" data-testid="passkeys-settings-page">
      <h1 className="font-semibold mb-1">Security</h1>
      <p className="text-sm text-muted-foreground mb-6">
        Passkeys and authenticator recovery for your account.
      </p>

      {isAdmin && (
        <Card className="mb-4" data-testid="mfa-recovery-card">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Authenticator recovery codes</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Generate a fresh set of one-time codes. Previous codes stop working immediately.
            </p>
            {recoveryCodes ? (
              <>
                <ul className="grid grid-cols-2 gap-2 font-mono text-sm">
                  {recoveryCodes.map((code) => (
                    <li key={code} className="rounded-md border bg-muted/40 px-2 py-1.5 text-center">{code}</li>
                  ))}
                </ul>
                <label className="flex items-start gap-2 text-sm text-muted-foreground">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={recoverySaved}
                    onChange={(e) => setRecoverySaved(e.target.checked)}
                  />
                  <span>I saved these recovery codes</span>
                </label>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!recoverySaved}
                  onClick={() => setRecoveryCodes(null)}
                >
                  Done
                </Button>
              </>
            ) : (
              <Button type="button" variant="outline" disabled={busy} onClick={handleRegenRecovery} data-testid="mfa-regen-recovery">
                Regenerate recovery codes
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="space-y-4" aria-busy="true">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-36 w-full" />
        </div>
      ) : !enabled ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            Passkeys are not enabled yet. An admin can turn them on under Settings → Security (requires HTTPS; RP is derived from the app URL).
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
            <div className="signal-banner signal-banner-exception p-3 text-sm" data-testid="passkey-shared-device-warning">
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
                    className="flex items-center justify-between gap-2 rounded-md border px-3 py-2"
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
                      onClick={() => setRevokeTarget(c)}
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
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={busy || creds.length >= 5} data-testid="passkey-settings-enroll">
                    {enrolling ? <Loader2 className="animate-spin mr-2" size={16} /> : <Fingerprint size={16} className="mr-2" />}
                    {enrolling ? "Waiting for biometric…" : "Create passkey"}
                  </Button>
                  {enrolling && (
                    <Button type="button" variant="ghost" onClick={handleCancelEnroll} data-testid="passkey-settings-cancel">
                      Cancel
                    </Button>
                  )}
                </div>
                {enrolling && (
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    Waiting for fingerprint / Face ID. Cancel if the prompt does not appear.
                  </p>
                )}
                {creds.length >= 5 && (
                  <p className="text-xs text-muted-foreground">Maximum of 5 passkeys reached. Remove one to add another.</p>
                )}
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      <AlertDialog open={Boolean(revokeTarget)} onOpenChange={(open) => { if (!open) setRevokeTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove passkey?</AlertDialogTitle>
            <AlertDialogDescription>
              Remove passkey “{revokeTarget?.device_label}”? You can enroll this device again later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleRevoke} disabled={busy}>
              {busy ? "Removing…" : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
