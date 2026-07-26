import React, { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Fingerprint, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "../lib/auth";
import {
  dismissPasskeyPrompt,
  isPasskeyPromptDismissed,
  isWebAuthnSupported,
} from "../lib/webauthn";
import { useWebauthnCredentials, useWebauthnStatus, useInvalidateWebauthn } from "../hooks/use-webauthn-status";
import { enterMotion } from "../lib/motion";

/** Max wait for OS biometric prompt before surfacing a timeout message. */
const PASSKEY_WAIT_TIMEOUT_MS = 60_000;

/**
 * Post-login opt-in banner: enable fingerprint / Face ID after password login.
 */
export function PasskeyEnrollBanner({ sharedDeviceWarning = false }) {
  const preferReduced = useReducedMotion();
  const { user, enrollPasskey } = useAuth();
  const [visible, setVisible] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [deviceLabel, setDeviceLabel] = useState("");
  const abortRef = useRef(null);
  const canPrompt = Boolean(user?.id) && isWebAuthnSupported() && !isPasskeyPromptDismissed(user?.id);
  const { data: status, isLoading: statusLoading } = useWebauthnStatus({ enabled: canPrompt });
  const { data: creds, isLoading: credsLoading } = useWebauthnCredentials(canPrompt && Boolean(status?.enabled));
  const invalidateWebauthn = useInvalidateWebauthn();
  const isResolving =
    canPrompt && (statusLoading || (Boolean(status?.enabled) && credsLoading));

  useEffect(() => {
    if (!canPrompt || !status?.enabled) {
      setVisible(false);
      return;
    }
    if (Array.isArray(creds) && creds.length === 0) setVisible(true);
    else if (Array.isArray(creds) && creds.length > 0) setVisible(false);
  }, [canPrompt, status, creds]);

  useEffect(() => () => {
    abortRef.current?.abort();
  }, []);

  const handleDismiss = () => {
    abortRef.current?.abort();
    if (user?.id) dismissPasskeyPrompt(user.id);
    setVisible(false);
    setShowForm(false);
    setEnrolling(false);
  };

  const handleCancelEnroll = () => {
    abortRef.current?.abort();
    setEnrolling(false);
    toast.message("Passkey setup cancelled");
  };

  const handleEnroll = async (e) => {
    e.preventDefault();
    const label = deviceLabel.trim();
    if (!label) {
      toast.error("Enter a device label (e.g. My iPhone)");
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), PASSKEY_WAIT_TIMEOUT_MS);
    setEnrolling(true);
    try {
      await enrollPasskey(label, { signal: controller.signal });
      toast.success("Fingerprint / Face ID sign-in enabled");
      setVisible(false);
      invalidateWebauthn();
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        toast.message("Passkey setup timed out or was cancelled. Try again when ready.");
      } else if (err?.name === "NotAllowedError") {
        toast.message("Passkey setup cancelled");
      } else {
        toast.error(err?.response?.data?.detail || err?.message || "Could not enable passkey");
      }
    } finally {
      clearTimeout(timeoutId);
      abortRef.current = null;
      setEnrolling(false);
    }
  };

  const motionProps = preferReduced
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : enterMotion;

  if (isResolving && !visible) {
    return (
      <div
        className="mt-3 h-[4.5rem] rounded-md bg-primary/10 animate-pulse"
        aria-hidden="true"
        data-testid="passkey-enroll-banner-placeholder"
      />
    );
  }

  return (
    <AnimatePresence mode="wait">
      {visible && (
        <motion.div
          key="passkey-banner"
          {...motionProps}
          className={`mt-3 signal-banner p-3 space-y-2 ${sharedDeviceWarning ? "signal-banner-exception" : ""}`}
          data-testid="passkey-enroll-banner"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2 text-sm">
              <Fingerprint size={16} className="text-muted-foreground mt-0.5 shrink-0" />
              <div>
                <div className="font-medium text-foreground">Enable fingerprint / Face ID?</div>
                <div className="text-muted-foreground text-xs mt-0.5">
                  Faster sign-in next time on this device. Password still works anytime.
                </div>
                {sharedDeviceWarning && (
                  <div className="text-xs text-exception mt-1 font-medium" data-testid="passkey-shared-device-warning">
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
          <AnimatePresence>
            {showForm && (
              <motion.form
                key="passkey-form"
                {...motionProps}
                onSubmit={handleEnroll}
                className="space-y-2 pt-1 border-t"
              >
                <Label htmlFor="passkey-device-label">Device label</Label>
                <Input
                  id="passkey-device-label"
                  value={deviceLabel}
                  onChange={(e) => setDeviceLabel(e.target.value)}
                  placeholder="My iPhone"
                  maxLength={64}
                  required
                  autoFocus
                  disabled={enrolling}
                  data-testid="passkey-device-label-input"
                  aria-label="Device label for this passkey"
                />
                <div className="flex gap-2">
                  <Button type="submit" size="sm" disabled={enrolling} data-testid="passkey-enroll-confirm">
                    {enrolling ? <Loader2 className="animate-spin mr-2" size={14} /> : <Fingerprint size={14} className="mr-2" />}
                    {enrolling ? "Waiting…" : "Create passkey"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={enrolling ? handleCancelEnroll : handleDismiss}
                    data-testid="passkey-enroll-cancel"
                  >
                    Cancel
                  </Button>
                </div>
                {enrolling && (
                  <p className="text-xs text-muted-foreground" aria-live="polite">
                    Waiting for fingerprint / Face ID. Cancel if the prompt does not appear.
                  </p>
                )}
              </motion.form>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
