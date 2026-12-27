// Shows notifications, also when the app isn't open. It keeps no pages offline.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

// Safari takes the permission away from apps that receive a push and show nothing.
const mustShow = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(self.navigator.userAgent);

self.addEventListener("push", (event) => {
  let news = {};
  try {
    news = event.data ? event.data.json() : {};
  } catch {
    // Something else than the app sent it.
  }
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Someone looking at the app sees it there.
      if (!mustShow && windows.some((w) => w.focused)) return;
      await self.registration.showNotification(news.title || "Something new", {
        body: news.body || "",
        tag: news.tag,
        icon: "/brand/icon-512.png",
        data: { url: news.url || "/" },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => w.focused) || windows.find((w) => w.visibilityState === "visible") || windows[0];
      if (!open) return self.clients.openWindow(url.href);
      await open.focus().catch(() => {});
      open.postMessage({ type: "open", url: url.pathname + url.search });
    })(),
  );
});
