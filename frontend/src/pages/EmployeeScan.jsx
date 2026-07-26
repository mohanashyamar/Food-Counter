import React, { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Html5Qrcode, Html5QrcodeScannerState } from "html5-qrcode";
import { Button } from "../components/ui/button";
import { toast } from "sonner";
import { Camera, Loader2, UtensilsCrossed } from "lucide-react";
import { isDuplicateScan } from "../lib/scanDedup";

const SCANNER_ELEMENT_ID = "employee-qr-reader";
/** Delay so React StrictMode's phantom-mount cleanup never attaches video. */
const STRICT_MODE_MOUNT_GUARD_MS = 60;

/**
 * Resolve a scanned QR payload to an in-app collect path when it targets Collect.
 * Host/scheme in the QR may differ from this tab (http vs https, localhost vs LAN IP);
 * identity comes from the session, so only the /collect path matters.
 * @param {string} raw
 * @returns {string | null}
 */
const resolveCollectPath = (raw) => {
  const value = (raw || "").trim();
  if (!value) return null;
  if (value === "/collect" || value.startsWith("/collect?")) {
    return value.startsWith("/collect") ? value.split("#")[0] : "/collect";
  }
  try {
    const url = new URL(value, window.location.origin);
    if (url.pathname === "/collect" || url.pathname.startsWith("/collect/")) {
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

/** Message fragment(s) that identify the html5-qrcode / browser play() race that
 *  fires when the <video> element is removed from the DOM before play() resolves.
 *  This is a known-benign rejection inside html5-qrcode; nothing user-visible breaks. */
const BENIGN_PLAY_INTERRUPT_FRAGMENTS = [
  "The play() request was interrupted",
  "The play() request was interrupted because the media was removed from the document",
  "The play() request was interrupted by a call to pause()",
];

const isBenignPlayInterrupt = (reason) => {
  const msg =
    (reason && (reason.message || reason.reason || (typeof reason === "string" ? reason : ""))) || "";
  return BENIGN_PLAY_INTERRUPT_FRAGMENTS.some((f) => msg.includes(f));
};

export default function EmployeeScan() {
  const navigate = useNavigate();
  const scannerRef = useRef(null);
  const runningRef = useRef(false);
  const handledRef = useRef(false);
  const lastScanRef = useRef(null);
  const [isStarting, setIsStarting] = useState(true);
  const [error, setError] = useState("");
  const [liveStatus, setLiveStatus] = useState("Starting camera…");

  // Window-level filter for the benign play() interrupt so it never reaches
  // the CRA/webpack "uncaught runtime error" overlay. Scoped to this page's
  // lifetime; removed on unmount.
  useEffect(() => {
    const onRejection = (event) => {
      if (isBenignPlayInterrupt(event.reason)) {
        event.preventDefault();
      }
    };
    const onError = (event) => {
      if (isBenignPlayInterrupt(event.error) || isBenignPlayInterrupt(event.message)) {
        event.preventDefault();
      }
    };
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("error", onError, true);
    return () => {
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("error", onError, true);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let scanner = null;

    const handleDecoded = async (decodedText) => {
      if (handledRef.current) return;
      const now = Date.now();
      if (isDuplicateScan(lastScanRef.current, decodedText, now)) return;
      lastScanRef.current = { token: decodedText, ts: now };
      const path = resolveCollectPath(decodedText);
      if (!path) {
        toast.error("Not a Meal Register counter QR");
        return;
      }
      handledRef.current = true;
      setLiveStatus("Counter QR recognized. Opening Collect…");
      await safeStopScanner(scanner);
      runningRef.current = false;
      toast.success("Counter QR recognized");
      navigate(path, { replace: true });
    };

    const start = async () => {
      setIsStarting(true);
      setLiveStatus("Starting camera…");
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
        } else {
          setLiveStatus("Camera ready. Point at the counter QR.");
        }
      } catch (err) {
        if (!cancelled && !isBenignPlayInterrupt(err)) {
          setError(err?.message || "Camera permission denied or unavailable");
          setLiveStatus("");
        }
      } finally {
        if (!cancelled) setIsStarting(false);
      }
    };

    // Delay scanner creation slightly so React StrictMode's phantom-mount
    // (which immediately runs cleanup) never actually attaches a video element.
    // Real mount cleanup will fire after this timer and simply clear it.
    const timer = setTimeout(() => {
      if (cancelled) return;
      scanner = new Html5Qrcode(SCANNER_ELEMENT_ID, /* verbose */ false);
      scannerRef.current = scanner;
      start();
    }, STRICT_MODE_MOUNT_GUARD_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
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
        <h1 className="font-semibold">Scan counter QR</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Point your camera at the QR on the counter screen. You stay signed in and go straight to Collect.
        </p>
      </div>

      <div className="space-y-3">
        <div
          id={SCANNER_ELEMENT_ID}
          className="overflow-hidden border border-primary/30 bg-muted min-h-[40vh] aspect-[4/3]"
          aria-label="Camera viewfinder for scanning counter QR"
        />
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {liveStatus}
        </div>
        {isStarting && (
          <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
            <Loader2 size={16} className="animate-spin" /> Starting camera…
          </div>
        )}
        {error && (
          <div className="space-y-2 border-l-4 border-destructive pl-3" role="alert">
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
          <Button type="button" variant="outline" className="w-full min-h-12 border-primary/30" onClick={handleOpenCollect} data-testid="employee-scan-skip">
            Skip scan — open Collect
          </Button>
        )}
      </div>
    </div>
  );
}
