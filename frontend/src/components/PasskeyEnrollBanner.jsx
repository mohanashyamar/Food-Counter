import React, { useEffect, useState } from "react";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Fingerprint, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import client from "../lib/api";
import {
  dismissPasskeyPrompt,
  isPasskeyPromptDismissed,
  isWebAuthnSupported,
} from "../lib/webauthn";

/**
 * Post-login opt-in banner: enable fingerprint / Face ID after password login.
 */
export function PasskeyEnrollBanner({ sharedDeviceWarning = false }) {
  const { user, enrollPasskey } = useAuth();
  const [visible, setVisible] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("");

  useEffect(() => {
    let cancelled = false;
    const check = async () => {
      if (!user?.id || !isWebAuthnSupported()) return;
      if (isPasskeyPromptDismissed(user.id)) return;
      try {
        const { data: status } = await client.get("/auth/webauthn/status");
        if (!status.enabled || cancelled) return;
        const { data: creds } = await client.get("/auth/webauthn/credentials");
        if (!cancelled && Array.isArray(creds) && creds.length === 0) {
          setVisible(true);
        }
      } catch {
        /* feature off or not ready */
      }
    };
    check();
    return () => { cancelled = true; };
  }, [user?.id]);

  const handleDismiss = () => {
    if (user?.id) dismissPasskeyPrompt(user.id);
    setVisible(false);
    setShowForm(false);
  };

  const handleEnroll = async (e) => {
    e.preventDefault();
    const label = deviceLabel.trim();
    if (!label) {
      toast.error("Enter a device label (e.g. My iPhone)");
      return;
    }
    setEnrolling(true);
    try {
      await enrollPasskey(label);
      toast.success("Fingerprint / Face ID sign-in enabled");
      setVisible(false);
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || "Could not enable passkey";
      if (err?.name === "NotAllowedError") {
        toast.message("Passkey setup cancelled");
      } else {
        toast.error(msg);
      }
    } finally {
      setEnrolling(false);
    }
  };

  if (!visible) return null;

  return (
    <div className="mt-3 rounded-lg bg-muted/60 border p-3 space-y-2" data-testid="passkey-enroll-banner">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2 text-sm">
          <Fingerprint size={16} className="text-muted-foreground mt-0.5 shrink-0" />
          <div>
            <div className="font-medium text-foreground">Enable fingerprint / Face ID?</div>
            <div className="text-muted-foreground text-xs mt-0.5">
              Faster sign-in next time on this device. Password still works anytime.
            </div>
            {sharedDeviceWarning && (
              <div className="text-xs text-amber-700 dark:text-amber-400 mt-1" data-testid="passkey-shared-device-warning">
                Only set this up on a personal device — not a shared counter tablet.
              </div>
            )}
          </div>
        </div>
        {!showForm && (
          <div className="flex gap-2 shrink-0">
            <Button size="sm" variant="ghost" onClick={handleDismiss} data-testid="passkey-enroll-dismiss">
              Not now
            </Button>
            <Button size="sm" variant="outline" onClick={() => setShowForm(true)} data-testid="passkey-enroll-start">
              Enable
            </Button>
          </div>
        )}
      </div>
      {showForm && (
        <form onSubmit={handleEnroll} className="space-y-2 pt-1 border-t">
          <Label htmlFor="passkey-device-label">Device label</Label>
          <Input
            id="passkey-device-label"
            value={deviceLabel}
            onChange={(e) => setDeviceLabel(e.target.value)}
            placeholder="My iPhone"
            maxLength={64}
            required
            autoFocus
            data-testid="passkey-device-label-input"
            aria-label="Device label for this passkey"
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={enrolling} data-testid="passkey-enroll-confirm">
              {enrolling ? <Loader2 className="animate-spin mr-2" size={14} /> : <Fingerprint size={14} className="mr-2" />}
              {enrolling ? "Waiting…" : "Create passkey"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={handleDismiss}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
