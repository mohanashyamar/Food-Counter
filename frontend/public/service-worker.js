/* Minimal app-shell service worker.
 *
 * This app is inherently online-only (live cutoffs, live headcounts), so this
 * worker does not cache or serve API responses (/api/*) — only enables
 * install-to-home-screen and instant repeat loads of the static shell.
 * Navigation offline falls back to /offline.html (honest "needs network" page).
 * Updates wait for an explicit SKIP_WAITING message from the client UI.
 */
const CACHE_NAME = "meal-register-shell-v2";
const SHELL_ASSETS = [
  "/",
  "/offline.html",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-512-maskable.png",
  "/icons/apple-touch-icon.png",
];

const normalizeNotificationUrl = (raw) => {
  if (!raw || typeof raw !== "string") return "/";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/";
  const lower = trimmed.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("http:") || lower.startsWith("https:")) {
    return "/";
  }
  return trimmed;
};

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") {
    self.skipWaiting();
  }
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.pathname.startsWith("/api/")) return;

  const isNavigate = request.mode === "navigate";

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          if (cached) return cached;
          if (isNavigate) {
            const offline = await caches.match("/offline.html");
            if (offline) return offline;
          }
          throw new Error("offline");
        });
      return cached || network;
    })
  );
});

self.addEventListener("push", (event) => {
  let payload = { title: "Meal Register", body: "", url: "/" };
  if (event.data) {
    try {
      payload = { ...payload, ...event.data.json() };
    } catch {
      payload.body = event.data.text();
    }
  }
  const safeUrl = normalizeNotificationUrl(payload.url);
  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { url: safeUrl },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = normalizeNotificationUrl(event.notification.data?.url || "/");
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clientList) => {
      const existing = clientList.find((c) => {
        try {
          return new URL(c.url).pathname === url;
        } catch {
          return false;
        }
      });
      if (existing && "focus" in existing) return existing.focus();
      if (existing && "navigate" in existing) return existing.navigate(url);
      return self.clients.openWindow(url);
    })
  );
});
