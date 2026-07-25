import { useCallback, useEffect, useState } from "react";
import { getCurrentPushSubscription, pushSupported, subscribeToPush, unsubscribeFromPush } from "../lib/push";

export function usePushNotifications() {
  const [supported] = useState(pushSupported());
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!supported) { setLoading(false); return; }
    getCurrentPushSubscription()
      .then((sub) => setEnabled(!!sub))
      .finally(() => setLoading(false));
  }, [supported]);

  const enable = useCallback(async () => {
    setLoading(true);
    try {
      await subscribeToPush();
      setEnabled(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const disable = useCallback(async () => {
    setLoading(true);
    try {
      await unsubscribeFromPush();
      setEnabled(false);
    } finally {
      setLoading(false);
    }
  }, []);

  return { supported, enabled, loading, enable, disable };
}
