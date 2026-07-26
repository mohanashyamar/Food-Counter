import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { applyUpdate } from "../serviceWorkerRegistration";

/**
 * Shows a one-shot "reload to update" toast when a waiting service worker is ready.
 * Registration itself is started from index.js with onUpdate wired here via custom event.
 */
export function ServiceWorkerUpdateToast() {
  const shownRef = useRef(false);

  useEffect(() => {
    const handleUpdate = (event) => {
      const registration = event.detail;
      if (!registration?.waiting || shownRef.current) return;
      shownRef.current = true;
      toast.message("Update available", {
        description: "Reload to get the latest Meal Register.",
        duration: Infinity,
        action: {
          label: "Reload",
          onClick: () => applyUpdate(registration),
        },
      });
    };
    window.addEventListener("mr-sw-update", handleUpdate);
    return () => window.removeEventListener("mr-sw-update", handleUpdate);
  }, []);

  return null;
}
