const CACHE_NAME = "inchat-shell-v5";
const APP_SHELL = ["/", "/index.html", "/favicon.svg", "/manifest.webmanifest", "/fonts/material-symbols-rounded.woff2?v=115", "/brand/mark.svg", "/brand/logo.svg", "/brand/logo-night.svg", "/icon-192.png", "/badge.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith("inchat-shell-") && key !== CACHE_NAME)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin
    || url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/")) return;

  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok) {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => cache.put("/", copy));
      }
      return response;
    }).catch(async () => {
      const cachedShell = await caches.match("/");
      if (cachedShell) return cachedShell;
      return Response.error();
    }));
    return;
  }

  if (!/^\/(assets|fonts|brand)\//.test(url.pathname) && !APP_SHELL.includes(url.pathname)) return;

  event.respondWith(caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      if (!response.ok) return response;
      const copy = response.clone();
      void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      return response;
    });
  }));
});

// Notifications while INChat is closed.
const appWindows = () => self.clients.matchAll({ type: "window", includeUncontrolled: true });

async function notify(note) {
  const shown = await self.registration.getNotifications({ tag: note.tag });
  if (note.kind === "call" && note.ended) shown.forEach((item) => item.close());
  // Someone looking at INChat already sees the message or the ringing screen.
  const watching = (await appWindows()).some((page) => page.focused && page.visibilityState === "visible");
  if (watching && (note.kind === "messages" || note.kind === "call")) return;
  const ringing = note.kind === "call" && !note.ended;
  // Behind a passcode, a notification says that something came but not what.
  const lock = await caches.open("inchat-state").then((cache) => cache.match("/lock")).then((found) => found?.json()).catch(() => null);
  if (lock?.hide && (lock.locked || !(await appWindows()).length) && note.kind !== "security") note = { ...note, title: "INChat", body: ringing ? "Incoming call" : note.kind === "call" ? "Missed call" : "New message" };
  await self.registration.showNotification(note.title || "INChat", {
    body: note.body || "",
    tag: note.tag || note.kind || "inchat",
    renotify: true,
    icon: "/icon-192.png",
    badge: "/badge.png",
    data: note,
    requireInteraction: ringing,
    vibrate: ringing ? [400, 200, 400, 200, 400, 200, 400] : [120, 60, 120],
    actions: ringing ? [{ action: "accept", title: "Accept" }, { action: "decline", title: "Decline" }] : [],
  });
}

self.addEventListener("push", (event) => {
  let note = {};
  try { note = event.data.json(); } catch { /* an empty push still shows a plain notice */ }
  event.waitUntil(notify(note));
});

self.addEventListener("notificationclick", (event) => {
  const note = event.notification.data || {};
  event.notification.close();
  if (event.action === "decline") {
    event.waitUntil(fetch("/api/push/decline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: note.callId, userId: note.userId, token: note.token }),
    }).catch(() => undefined));
    return;
  }
  const link = (note.url || "/") + (event.action === "accept" ? "&answer=1" : "");
  event.waitUntil(appWindows().then((pages) => {
    const page = pages.find((item) => item.focused) || pages[0];
    if (!page) return self.clients.openWindow(link);
    page.postMessage({ type: "inchat:open", url: link });
    return page.focus();
  }));
});
