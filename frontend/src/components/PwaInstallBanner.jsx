import React, { useEffect, useState } from "react";
import { Download, X } from "lucide-react";
import { Button } from "./ui/button";
import {
  capturePwaEvent,
  dismissInstallPrompt,
  isInstallPromptDismissed,
  isStandaloneDisplay,
} from "../lib/pwa-install";

/**
 * Captures beforeinstallprompt and shows a dismissible Install CTA.
 * @param {{ compact?: boolean, className?: string }} props
 */
export function PwaInstallBanner({ compact = false, className = "" }) {
  const [deferred, setDeferred] = useState(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (isStandaloneDisplay() || isInstallPromptDismissed()) return undefined;

    const onBeforeInstall = (event) => {
      event.preventDefault();
      setDeferred(event);
      setVisible(true);
      capturePwaEvent("pwa_install_prompt_available");
    };
    const onInstalled = () => {
      setDeferred(null);
      setVisible(false);
      capturePwaEvent("pwa_installed");
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const handleInstall = async () => {
    if (!deferred) return;
    capturePwaEvent("pwa_install_clicked");
    deferred.prompt();
    const choice = await deferred.userChoice.catch(() => null);
    capturePwaEvent("pwa_install_choice", { outcome: choice?.outcome || "unknown" });
    setDeferred(null);
    setVisible(false);
  };

  const handleDismiss = () => {
    dismissInstallPrompt();
    setVisible(false);
    capturePwaEvent("pwa_install_dismissed");
  };

  if (!visible || !deferred) return null;

  if (compact) {
    return (
      <div className={`flex items-center gap-2 ${className}`} data-testid="pwa-install-compact">
        <Button type="button" variant="outline" className="flex-1" onClick={handleInstall} aria-label="Install Meal Register app">
          <Download size={16} className="mr-2" /> Install app
        </Button>
        <Button type="button" variant="ghost" size="icon" onClick={handleDismiss} aria-label="Dismiss install prompt">
          <X size={16} />
        </Button>
      </div>
    );
  }

  return (
    <div
      className={`mx-4 mb-3 rounded-md border bg-card px-3 py-2.5 flex items-start gap-3 shadow-sm ${className}`}
      role="region"
      aria-label="Install app"
      data-testid="pwa-install-banner"
    >
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">Install Meal Register</div>
        <p className="text-xs text-muted-foreground mt-0.5">
          Add to your home screen for faster access on phones and counter devices.
        </p>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <Button type="button" size="sm" onClick={handleInstall} data-testid="pwa-install-button">
          <Download size={14} className="mr-1.5" /> Install
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={handleDismiss} aria-label="Dismiss" data-testid="pwa-install-dismiss">
          <X size={14} />
        </Button>
      </div>
    </div>
  );
}
