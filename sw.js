// Service worker: lets Revise open with no signal and be installed as an app.
// "Network first": always try to get the newest version, fall back to the saved
// copy when offline. So when you push an update to GitHub, your phone gets it
// the next time it opens with signal (no stale old version stuck forever).
//
// Every network request uses cache: "no-cache", meaning "check with GitHub
// first". Without it the browser happily reuses its own copy for up to
// 10 minutes after an update, and you get a new page with an OLD app.js.
//
// When you release: bump CACHE here AND the ?v= numbers in index.html.

const CACHE = "revise-v6";
const FILES = [
  "./",
  "./index.html",
  "./styles.css?v=6",
  "./app.js?v=6",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES.map(f => new Request(f, { cache: "reload" })))));
  self.skipWaiting();
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) {
    return;
  }
  event.respondWith(
    // req.url (not req) because page loads can't be copied with new options
    fetch(req.url, { cache: "no-cache", credentials: "same-origin" })
      .then(res => {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy));
        return res;
      })
      .catch(() => caches.match(req).then(hit => hit || caches.match("./index.html")))
  );
});
