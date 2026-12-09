/* Smart Plaster offline cache. Bump CACHE when assets change. */
const CACHE = "smart-plaster-v3";

const ASSETS = [
  "./index.html",
  "./styles.css",
  "./app.js",
  "./manifest.webmanifest",
  "./assets/logo.svg",
  "./assets/plaster.png",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(ASSETS);
      const index = await cache.match("./index.html");
      if (index) await cache.put("./", index);
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(cacheFirstNavigate(request, "./index.html"));
    return;
  }

  event.respondWith(cacheFirst(request));
});

function fetchFresh(request) {
  const opts = {};
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    opts.signal = AbortSignal.timeout(4000);
  }
  return fetch(request, opts);
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  const update = fetchFresh(request)
    .then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
      return response;
    })
    .catch(() => null);

  if (cached) return cached;
  const fresh = await update;
  if (fresh) return fresh;
  return new Response("Offline", { status: 503, statusText: "Offline" });
}

async function cacheFirstNavigate(request, fallback) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(fallback, { ignoreSearch: true })
    || await cache.match("./", { ignoreSearch: true })
    || await cache.match(request, { ignoreSearch: true });
  const update = fetchFresh(request)
    .then((response) => {
      if (response && response.ok) cache.put(fallback, response.clone());
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  const fresh = await update;
  if (fresh) return fresh;
  return new Response("Offline", { status: 503, statusText: "Offline" });
}
