/* FlipFinder service worker: offline app shell, network first. Deal data is never cached here. */
const VERSION = "flipfinder-v1";
const SHELL = ["./", "./index.html", "./app.js", "./config.js", "./styles.css", "./manifest.json", "./icons/icon.svg"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== VERSION).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const req = e.request; if (req.method !== "GET") return;
  if (new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(fetch(req).then((res) => { if (res && res.ok) { const c = res.clone(); caches.open(VERSION).then((x) => x.put(req, c)); } return res; })
    .catch(() => caches.match(req).then((h) => h || caches.match("./index.html"))));
});
