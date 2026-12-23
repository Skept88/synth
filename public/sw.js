// Keeps the app itself on the device so it opens without internet. Filled in by scripts/build-service-worker.mjs.
const VERSION = "__VERSION__";
const FILES = ["__FILES__"];
const SHELL = `shell-${VERSION}`;
/** Large files of the voice runtime, kept after first use. */
const VOICE = "voice-runtime";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith("shell-") && name !== SHELL) await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== location.origin) return;
  if (/^\/(api|owner|cdn-cgi)\//.test(url.pathname)) return;

  if (request.mode === "navigate") {
    // The newest version when online, the kept one otherwise.
    event.respondWith(fetch(request).catch(async () => (await caches.match("/")) ?? Response.error()));
  } else if (url.pathname.startsWith("/ort/") || url.pathname.startsWith("/_next/static/")) {
    const response = fromCacheFirst(request);
    // Next.js passes a worker its settings after a "#" in its address. A worker takes its address from the
    // response, which has lost that part, unless the response is a fresh copy with no address of its own.
    const isWorker = request.destination === "worker";
    event.respondWith(isWorker ? response.then((found) => new Response(found.body, found)) : response);
  } else {
    event.respondWith(fetch(request).catch(async () => (await caches.match(request)) ?? Response.error()));
  }
});

async function fromCacheFirst(request) {
  const kept = await caches.match(request);
  if (kept) return kept;
  const response = await fetch(request);
  if (response.ok && response.status === 200) {
    const isRuntime = new URL(request.url).pathname.startsWith("/ort/");
    const cache = await caches.open(isRuntime ? VOICE : SHELL);
    await cache.put(request, response.clone());
  }
  return response;
}
