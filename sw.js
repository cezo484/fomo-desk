/* sw.js — Grok Bot app shell cache (STEP 4 skeleton). Versioned; old
   caches are dropped on activate. Network-first for /api/* and the Plan B
   secret data path /d/* (never cache API or poll data), cache-first for
   the static shell. Relative paths so the app works under any subpath
   (GitHub Pages project site /fomo-desk/ as well as local /). */
const CACHE = "grok-bot-v1";
const SHELL = ["./", "app.css", "app.js", "chart.js",
  "manifest.json"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(
    keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (url.pathname.startsWith("/api/") || url.pathname.includes("/d/")) return; // never cache API or poll data
  e.respondWith(
    caches.match(e.request).then(hit => hit || fetch(e.request)));
});
