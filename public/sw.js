// Service worker do NotaBR: só mostra as notificações de resposta (Web Push).
// Não guarda nada em cache; o site continua funcionando igual sem ele.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  const scope = self.registration.scope; // termina em "/"
  const url = data.review_id ? `${scope}?resposta=${encodeURIComponent(data.review_id)}` : scope;
  event.waitUntil(
    self.registration.showNotification(data.title || "Nova resposta no NotaBR", {
      body: data.body || "",
      icon: `${scope}icon-192.png`,
      badge: `${scope}icon-192.png`,
      tag: data.review_id || "notabr",
      renotify: true,
      lang: "pt-BR",
      data: { url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || self.registration.scope;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (w.url.startsWith(self.registration.scope) && "focus" in w) {
          await w.focus();
          return w.navigate ? w.navigate(url) : undefined;
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
