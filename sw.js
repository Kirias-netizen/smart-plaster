/* Smart Plaster offline cache. Bump CACHE when assets change. */
const CACHE = "smart-plaster-v7";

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

  if (useNetworkFirst(url, request)) {
    event.respondWith(networkFirst(request));
    return;
  }

  event.respondWith(cacheFirst(request));
});

function useNetworkFirst(url, request) {
  if (request.mode === "navigate") return true;
  const file = url.pathname.split("/").pop() || "";
  return file === "index.html"
    || file === "app.js"
    || file === "styles.css"
    || file === "manifest.webmanifest";
}

function fetchFresh(request) {
  const opts = { cache: "no-store" };
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    opts.signal = AbortSignal.timeout(4000);
  }
  return fetch(request, opts);
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const fresh = await fetchFresh(request);
    if (fresh && fresh.ok) {
      if (request.mode === "navigate") {
        await cache.put("./index.html", fresh.clone());
        await cache.put("./", fresh.clone());
      } else {
        await cache.put(request, fresh.clone());
      }
      return fresh;
    }
  } catch (err) {
    /* Offline or timed out: use the cached copy. */
  }
  const cached = await cache.match(request, { ignoreSearch: true })
    || await cache.match("./index.html", { ignoreSearch: true })
    || await cache.match("./", { ignoreSearch: true });
  if (cached) return cached;
  return new Response("Offline", { status: 503, statusText: "Offline" });
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) {
    fetchFresh(request).then((response) => {
      if (response && response.ok) cache.put(request, response.clone());
    }).catch(() => {});
    return cached;
  }
  try {
    const fresh = await fetchFresh(request);
    if (fresh && fresh.ok) cache.put(request, fresh.clone());
    return fresh;
  } catch (err) {
    return new Response("Offline", { status: 503, statusText: "Offline" });
  }
}
