import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Html5Qrcode, Html5QrcodeScannerState } from "html5-qrcode";
import { Card, CardContent } from "../components/ui/card";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import { Camera, Loader2, UtensilsCrossed } from "lucide-react";

const SCANNER_ELEMENT_ID = "employee-qr-reader";

/**
 * Resolve a scanned QR payload to an in-app collect path when it targets this app.
 * @param {string} raw
 * @returns {string | null}
 */
const resolveCollectPath = (raw) => {
  const value = (raw || "").trim();
  if (!value) return null;
  if (value === "/collect" || value.startsWith("/collect?")) return "/collect";
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin === window.location.origin && url.pathname.startsWith("/collect")) {
      return `${url.pathname}${url.search}`;
    }
  } catch {
    /* not a URL */
  }
  return null;
};

/** Safely stop an Html5Qrcode instance regardless of its current internal state.
 *  html5-qrcode throws SYNCHRONOUSLY when stop() is called while not running/paused,
 *  which bypasses `.catch()`. This helper swallows both sync and async failures. */
const safeStopScanner = async (scanner) => {
  if (!scanner) return;
  try {
    const state = typeof scanner.getState === "function" ? scanner.getState() : null;
    const runningStates = new Set([
      Html5QrcodeScannerState?.SCANNING,
      Html5QrcodeScannerState?.PAUSED,
    ]);
    if (state != null && !runningStates.has(state)) return;
    await scanner.stop();
  } catch {
    /* scanner already stopped or not started */
  }
  try {
    scanner.clear();
  } catch {
    /* ignore */
  }
};

export default function EmployeeScan() {
  const navigate = useNavigate();
  const scannerRef = useRef(null);
  const runningRef = useRef(false);
  const handledRef = useRef(false);
  const [isStarting, setIsStarting] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, /* verbose */ false);
    scannerRef.current = scanner;

    const handleDecoded = async (decodedText) => {
      if (handledRef.current) return;
      const path = resolveCollectPath(decodedText);
      if (!path) {
        toast.error("Not a Meal Register counter QR");
        return;
      }
      handledRef.current = true;
      await safeStopScanner(scanner);
      runningRef.current = false;
      toast.success("Counter QR recognized");
      navigate(path, { replace: true });
    };

    const start = async () => {
      setIsStarting(true);
      setError("");
      try {
        await scanner.start(
          { facingMode: "environment" },
          { fps: 8, qrbox: { width: 240, height: 240 } },
          handleDecoded,
          () => {}
        );
        runningRef.current = true;
        if (cancelled) {
          await safeStopScanner(scanner);
          runningRef.current = false;
        }
      } catch (err) {
        if (!cancelled) {
          setError(err?.message || "Camera permission denied or unavailable");
        }
      } finally {
        if (!cancelled) setIsStarting(false);
      }
    };

    start();

    return () => {
      cancelled = true;
      const active = scannerRef.current;
      scannerRef.current = null;
      // Fire-and-forget; safeStopScanner never throws.
      safeStopScanner(active).finally(() => {
        runningRef.current = false;
      });
    };
  }, [navigate]);

  const handleOpenCollect = () => {
    navigate("/collect");
  };

  const handleRetry = () => {
    window.location.reload();
  };

  return (
    <div className="max-w-md mx-auto px-4 py-6 lg:py-10" data-testid="employee-scan-page">
      <div className="mb-6">
        <div className="text-xs text-muted-foreground">Food counter</div>
        <h1 className="text-2xl font-display font-semibold">Scan counter QR</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Point your camera at the QR on the counter screen. You stay signed in and go straight to Collect.
        </p>
      </div>

      <Card>
        <CardContent className="pt-4 space-y-3">
          <div
            id={SCANNER_ELEMENT_ID}
            className="overflow-hidden rounded-xl bg-muted min-h-[280px]"
            aria-label="Camera viewfinder for scanning counter QR"
          />
          {isStarting && (
            <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 size={16} className="animate-spin" /> Starting camera…
            </div>
          )}
          {error && (
            <div className="space-y-2" role="alert">
              <p className="text-sm text-destructive">{error}</p>
              <p className="text-xs text-muted-foreground">
                Allow camera access for this site, or open Collect without scanning.
              </p>
              <div className="flex gap-2">
                <Button type="button" variant="outline" onClick={handleRetry} data-testid="employee-scan-retry">
                  <Camera size={14} className="mr-1" /> Retry camera
                </Button>
                <Button type="button" onClick={handleOpenCollect} data-testid="employee-scan-open-collect">
                  <UtensilsCrossed size={14} className="mr-1" /> Open Collect
                </Button>
              </div>
            </div>
          )}
          {!error && !isStarting && (
            <Button type="button" variant="outline" className="w-full" onClick={handleOpenCollect} data-testid="employee-scan-skip">
              Skip scan — open Collect
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
