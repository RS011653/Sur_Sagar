/* Sur-Sagar (Free Radio App) service worker - v6
   Network-first: always loads the latest files from the website; cache is used only when offline.
   On activation it deletes ALL older caches (raja-radio-shell-v1, raja-radio-v4, sur-sagar-v5 ...). */
const CACHE_NAME = "sur-sagar-v6";
const APP_SHELL = ["./","./index.html","./styles.css","./app.js","./manifest.json","./favicon.ico","./favicon-32.png",
  "./apple-touch-icon.png","./icon-96.png","./icon-192.png","./icon-512.png","./icon-maskable-192.png","./icon-maskable-512.png"];
self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME)
    .then(cache => Promise.all(APP_SHELL.map(u => cache.add(new Request(u, { cache: "reload" })).catch(() => null))))
    .then(() => self.skipWaiting()));
});
self.addEventListener("activate", event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("message", e => { if (e.data === "SKIP_WAITING") self.skipWaiting(); });
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || req.headers.has("range")) return;
  if (url.pathname.endsWith("version.json")) return;           // always straight from the website
  event.respondWith(fetch(req, { cache: "no-cache" }).then(res => {
    if (res && res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE_NAME).then(c => c.put(req, copy)); }
    return res;
  }).catch(async () => {
    const cached = await caches.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === "navigate") return (await caches.match("./index.html")) || (await caches.match("./"));
    return Response.error();
  }));
});
