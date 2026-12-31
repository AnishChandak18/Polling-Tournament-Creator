/* Stadium Pulse service worker: shows "picks lock soon" reminders. */

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: "Stadium Pulse", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Stadium Pulse";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "Picks lock soon.",
      icon: "/stadium-pulse-favicon.png",
      badge: "/stadium-pulse-favicon.png",
      tag: data.tag || "stadium-pulse",
      data: { url: data.url || "/dashboard" },
    })
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || "/dashboard";
  const target = new URL(path, self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const w of windows) {
        if (new URL(w.url).origin === self.location.origin && "focus" in w) {
          return w.focus().then((focused) => (focused && "navigate" in focused ? focused.navigate(target) : focused));
        }
      }
      return self.clients.openWindow(target);
    })
  );
});
