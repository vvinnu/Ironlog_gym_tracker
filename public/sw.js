
const CACHE = "ironlog-v3";
const BASE = self.registration.scope;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll([
        BASE,
        BASE + "manifest.webmanifest",
        BASE + "icon-192.png",
        BASE + "icon-512.png"
      ])
    )
  );
  // Let open sessions continue on their current worker until the tabs close.
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    Promise.all([
      caches.keys().then((keys) =>
        Promise.all(
          keys
            .filter((key) => ["ironlog-v1", "ironlog-v2"].includes(key))
            .map((key) => caches.delete(key))
        )
      ),
      self.clients.claim()
    ])
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  if (!event.request.url.startsWith(BASE)) return;

  event.respondWith(
    fetch(event.request).catch(() => caches.match(event.request))
  );
});
