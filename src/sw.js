// Opens the app without a connection, and receives a video from Android's Share menu.
const VERSION = "dev"; // both are filled in by the build (vite.config.ts)
/** Where the app lives on its site. */
const BASE = new URL(registration.scope).pathname;
const ASSETS = [/* assets */].map((f) => BASE + f);
const CACHE = `instract-${VERSION}`;
/** ffmpeg is large and its address holds its version: it stays when the app changes. */
const ENGINE = "instract-ffmpeg";
const SHARED = "instract-shared";
const PAGE = ["", "manifest.webmanifest", "icon.svg", "icon-192.png"].map((f) => BASE + f);

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll([...PAGE.map((u) => new Request(u, { cache: "reload" })), ...ASSETS]))
      .then(() => self.skipWaiting())
  );
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("instract-") && ![CACHE, ENGINE, SHARED].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function receive(request) {
  const go = (what) => Response.redirect(`${BASE}?share=${what}`, 303);
  try {
    const form = await request.formData();
    const video = form.getAll("video").find((f) => f instanceof File && f.size);
    if (!video) return go("link");
    const headers = { "content-type": video.type || "video/mp4", "x-name": encodeURIComponent(video.name || "video.mp4") };
    await (await caches.open(SHARED)).put(`${BASE}shared`, new Response(video, { headers }));
    return go("video");
  } catch {
    return go("video"); // the page finds nothing, and says so
  }
}
async function engine(request, path) {
  const cache = await caches.open(ENGINE);
  const hit = await cache.match(path);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    for (const old of await cache.keys()) if (!old.url.includes(path.slice(0, path.lastIndexOf("/")))) await cache.delete(old);
    await cache.put(path, res.clone()).catch(() => {});
  }
  return res;
}
// The page comes from the network first, so that an update shows at the next opening.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin) return;
  if (e.request.method === "POST" && url.pathname === `${BASE}share`) return e.respondWith(receive(e.request));
  if (e.request.method !== "GET") return;
  if (url.pathname.startsWith(`${BASE}ffmpeg/`)) e.respondWith(engine(e.request, url.pathname));
  else if (e.request.mode === "navigate") e.respondWith(fetch(e.request).catch(() => caches.match(BASE)));
  else if (url.pathname.startsWith(`${BASE}assets/`) || PAGE.includes(url.pathname)) e.respondWith(caches.match(url.pathname, { ignoreVary: true }).then((hit) => hit ?? fetch(e.request)));
});
