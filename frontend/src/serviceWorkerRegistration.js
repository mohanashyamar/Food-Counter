/** Registers the app-shell service worker in production builds only. */

let refreshing = false;

const notifyControllerChange = () => {
  if (refreshing) return;
  refreshing = true;
  window.location.reload();
};

/**
 * Activate a waiting service worker, then reload once it takes control.
 * @param {ServiceWorkerRegistration} registration
 */
export function applyUpdate(registration) {
  const waiting = registration?.waiting;
  if (!waiting) return;
  waiting.postMessage({ type: "SKIP_WAITING" });
}

/**
 * @param {{ onUpdate?: (registration: ServiceWorkerRegistration) => void }} [options]
 */
export function register(options = {}) {
  if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;

  const { onUpdate } = options;

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/service-worker.js")
      .then((registration) => {
        if (registration.waiting) {
          onUpdate?.(registration);
        }

        registration.addEventListener("updatefound", () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed" && navigator.serviceWorker.controller) {
              onUpdate?.(registration);
            }
          });
        });
      })
      .catch(() => {});

    navigator.serviceWorker.addEventListener("controllerchange", notifyControllerChange);
  });
}

export function unregister() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker.getRegistrations().then((regs) => {
    regs.forEach((r) => r.unregister());
  });
}
