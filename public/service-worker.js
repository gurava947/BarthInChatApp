const CACHE_NAME = "inchat-shell-v16";
// Right after a new version goes live a file can be answered with the page itself. Kept under the name of a script, that page
// stopped INChat from opening on this device, every time.
const isPage = (response) => /text\/html/.test(response.headers.get("content-type") || "");
const MEDIA_CACHE = "inchat-media";
const APP_SHELL = ["/", "/index.html", "/boot.js", "/opening.js", "/favicon.svg", "/manifest.webmanifest", "/fonts/material-symbols-rounded.woff2?v=115", "/brand/mark.svg", "/brand/logo.svg", "/brand/open-mark.webp", "/brand/logo-night.svg", "/icon-192.png", "/badge.png"];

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
        // "inchat-kept" held the chats of 1.22.0, which was taken back; nothing reads or clears it any more.
        .filter((key) => (key.startsWith("inchat-shell-") && key !== CACHE_NAME) || key === "inchat-kept")
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

// Sharing from another app: the files and words wait in a cache until INChat opens and asks who to send them to.
async function takeShare(request) {
  const form = await request.formData();
  const cache = await caches.open("inchat-share");
  for (const key of await cache.keys()) await cache.delete(key);
  const files = form.getAll("media").filter((item) => typeof item !== "string" && item.size > 0).slice(0, 10);
  const names = [];
  for (const [index, file] of files.entries()) {
    const path = `/shared/${index}`;
    names.push({ path, name: file.name || `shared-${index}`, type: file.type });
    await cache.put(path, new Response(file, { headers: { "Content-Type": file.type || "application/octet-stream" } }));
  }
  const words = ["title", "text", "url"].map((key) => String(form.get(key) || "").trim()).filter(Boolean);
  await cache.put("/shared/note", new Response(JSON.stringify({ text: [...new Set(words)].join("\n"), files: names, at: Date.now() }), { headers: { "Content-Type": "application/json" } }));
  return Response.redirect("/?share=1", 303);
}

// Photos and voice messages seen once are kept on the device up to the size chosen in Settings › Data and storage.
async function mediaLimit() {
  const saved = await caches.open("inchat-state").then((cache) => cache.match("/media-limit")).catch(() => null);
  return saved ? Number(await saved.text()) || 0 : 0;
}
async function trimMedia(limit) {
  const cache = await caches.open(MEDIA_CACHE);
  const keys = await cache.keys();
  const sizes = await Promise.all(keys.map(async (key) => Number((await cache.match(key))?.headers.get("x-inchat-size") || 0)));
  let total = sizes.reduce((sum, size) => sum + size, 0);
  // The oldest go first.
  for (let index = 0; index < keys.length && total > limit; index += 1) {
    await cache.delete(keys[index]);
    total -= sizes[index];
  }
}
// Tells the page that asked how much came from the network (Settings › Data usage); the page cannot time what this worker fetches.
async function reportBytes(clientId, request, bytes) {
  if (!clientId || !(bytes > 0)) return;
  const client = await self.clients.get(clientId).catch(() => null);
  if (client) client.postMessage({ type: "data-used", url: new URL(request.url).pathname, initiator: request.destination === "image" ? "img" : request.destination, bytes });
}
async function mediaFromCache(request, clientId) {
  const limit = await mediaLimit();
  if (!limit) {
    const direct = await fetch(request);
    void reportBytes(clientId, request, Number(direct.headers.get("content-length")) || 0);
    return direct;
  }
  const cache = await caches.open(MEDIA_CACHE);
  const kept = await cache.match(request);
  if (kept) return kept;
  const answer = await fetch(request);
  const type = answer.headers.get("content-type") || "";
  let bytes = Number(answer.headers.get("content-length")) || 0;
  if (answer.status === 200 && answer.type === "basic" && /^(image|audio)\//.test(type)) {
    const body = await answer.clone().blob();
    bytes = body.size;
    if (body.size < limit / 4) {
      const headers = new Headers(answer.headers);
      headers.set("x-inchat-size", String(body.size));
      await cache.put(request, new Response(body, { status: 200, headers }));
      await trimMedia(limit);
    }
  }
  void reportBytes(clientId, request, bytes);
  return answer;
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method === "GET" && url.origin === self.location.origin && url.pathname.startsWith("/api/media/")
    && !request.headers.has("range") && url.searchParams.get("download") !== "1"
    // A view-once photo is never kept on the device.
    && !url.searchParams.has("once")) {
    event.respondWith(mediaFromCache(request, event.clientId).catch(() => fetch(request)));
    return;
  }
  if (request.method === "POST" && url.origin === self.location.origin && url.pathname === "/share-target") {
    event.respondWith(takeShare(request).catch(() => Response.redirect("/?share=0", 303)));
    return;
  }
  if (request.method !== "GET" || url.origin !== self.location.origin
    || url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/")) return;

  // The download page and the Android app are not INChat's own page, which is kept for opening without a connection.
  if (/^\/(get(\/|$)|inchat\.apk$|\.well-known\/)/.test(url.pathname)) return;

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

  if (!/^\/(app|fonts|brand)\//.test(url.pathname) && !APP_SHELL.includes(url.pathname)) return;

  const page = url.pathname === "/" || url.pathname.endsWith(".html");
  event.respondWith(caches.match(request).then((cached) => {
    if (cached && (page || !isPage(cached))) return cached;
    // Asked of the server, not of what the browser keeps by itself: a wrong answer there would be found again and again.
    return fetch(new Request(request, { cache: "no-cache" })).then((response) => {
      if (!response.ok || (!page && isPage(response))) return response;
      const copy = response.clone();
      void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
      return response;
    }, async (error) => {
      // Without a connection the browser's own copy will do: a part fetched before this worker took over is only there.
      const own = await fetch(new Request(request, { cache: "force-cache" }));
      if (!own.ok || (!page && isPage(own))) throw error;
      return own;
    });
  }));
});

// Notifications while INChat is closed.
// The download page is a tab of this site too, but nothing of INChat can open in it.
const isDownloadPage = (page) => /^\/get(\/|$)/.test(new URL(page.url).pathname);
const appWindows = async () => (await self.clients.matchAll({ type: "window", includeUncontrolled: true })).filter((page) => !isDownloadPage(page));

// The installed app and the browser's tabs share this worker. Pages inside the app say so when they open (src/main.tsx),
// so that a notification opens the app and not a tab that was left behind.
const state = () => caches.open("inchat-state");
const installedApp = () => state().then((cache) => cache.match("/app-pages")).then((found) => found?.json()).catch(() => null);
self.addEventListener("message", (event) => {
  if (event.data?.type !== "inchat:app" || !event.source?.id) return;
  event.waitUntil(installedApp().then(async (known) => {
    const ids = [event.source.id, ...(known?.ids ?? [])].slice(0, 8);
    await (await state()).put("/app-pages", new Response(JSON.stringify({ ids, at: Date.now() })));
  }));
});
/** The page a notification should use. None when the app is installed but not open: a new window then opens in the app. */
async function pageToOpen() {
  const pages = await appWindows();
  const app = await installedApp();
  const known = app && app.at > Date.now() - 30 * 86_400_000;
  const usable = known ? pages.filter((page) => app.ids.includes(page.id)) : pages;
  return usable.find((page) => page.focused) || usable[0];
}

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
    // The Android app picks the sound by this mark (android/, NoticeService).
    tag: `${note.tag || note.kind || "inchat"}${note.silent ? "~quiet" : ""}`,
    renotify: true,
    icon: "/icon-192.png",
    badge: "/badge.png",
    data: note,
    requireInteraction: ringing,
    // The phone plays its own notification sound, unless Message sound is off in INChat. A silent notice may not ask to vibrate.
    ...(note.silent ? { silent: true } : { silent: false, vibrate: ringing ? [400, 200, 400, 200, 400, 200, 400] : [120, 60, 120] }),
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
  event.waitUntil(pageToOpen().then((page) => {
    if (!page) return self.clients.openWindow(link);
    page.postMessage({ type: "inchat:open", url: link });
    return page.focus();
  }));
});
