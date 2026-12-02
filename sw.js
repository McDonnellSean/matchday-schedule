const CACHE = "matchday-shell-v20";
const SHELL = ["./", "./index.html", "./style.css?v=20", "./app.js?v=20", "./manifest.webmanifest", "./icons/icon.svg", "./icons/mascot.svg", "./icons/brand.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  // Live schedule data: network only (the app keeps its own data cache).
  if (url.hostname.includes("espn.com")) {
    event.respondWith(fetch(event.request));
    return;
  }
  // Page loads: network first so new versions show up immediately,
  // falling back to the cached shell when offline.
  if (event.request.mode === "navigate") {
    event.respondWith(
      fetch(event.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put("./index.html", copy));
        return res;
      }).catch(() => caches.match("./index.html"))
    );
    return;
  }
  // Other shell assets: network first, cache fallback, keep cache fresh.
  event.respondWith(
    fetch(event.request).then((res) => {
      if (res.ok && url.origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
      }
      return res;
    }).catch(() => caches.match(event.request))
  );
});
