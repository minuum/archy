const SHELL_CACHE = "archy-shell-v1";
const AUDIO_CACHE = "archy-offline-audio-v1";

const PRECACHE_URLS = [
  "/",
  "/ep/next-ep",
  "/original-ceremony",
  "/icon.svg",
  "/covers/next-ep-cover.jpg",
  "/fonts/PretendardVariable.woff2",
  "/fonts/PlusJakartaSans-ExtraBold.woff2",
  "/fonts/JetBrainsMono-Medium.woff2",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== AUDIO_CACHE)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

async function serveAudioWithRange(request) {
  const url = new URL(request.url);
  const cacheKey = `${url.origin}${url.pathname}${url.search}`;
  const cache = await caches.open(AUDIO_CACHE);
  const cached = await cache.match(cacheKey);

  if (!cached) {
    return fetch(request);
  }

  const rangeHeader = request.headers.get("range");
  if (!rangeHeader) {
    return cached;
  }

  const buf = await cached.arrayBuffer();
  const total = buf.byteLength;
  const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
  if (!match) {
    return cached;
  }

  const start = Number(match[1]);
  const end = match[2] ? Math.min(Number(match[2]), total - 1) : total - 1;
  if (start >= total || start > end) {
    return new Response(null, {
      status: 416,
      headers: { "Content-Range": `bytes */${total}` },
    });
  }

  const slice = buf.slice(start, end + 1);
  return new Response(slice, {
    status: 206,
    headers: {
      "Content-Range": `bytes ${start}-${end}/${total}`,
      "Accept-Ranges": "bytes",
      "Content-Length": String(slice.byteLength),
      "Content-Type": cached.headers.get("Content-Type") || "audio/mpeg",
    },
  });
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Audio streaming routes: serve from offline cache (with 206 Range support) if saved
  if (
    (url.pathname.startsWith("/api/original-ceremony/youtube") &&
      url.searchParams.has("file") &&
      !url.searchParams.has("download")) ||
    (url.pathname.startsWith("/api/original-ceremony/audio/") &&
      !url.searchParams.has("download"))
  ) {
    event.respondWith(serveAudioWithRange(req));
    return;
  }

  // Skip other API routes (sync, notion, analyze, upload)
  if (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/original-ceremony/cover")) {
    return;
  }

  // Navigation & static assets: network-first with cache fallback
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(SHELL_CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(async () => {
        const cached = await caches.match(req);
        if (cached) return cached;
        if (req.mode === "navigate") {
          return (await caches.match("/ep/next-ep")) || (await caches.match("/"));
        }
        return new Response("Offline", { status: 503 });
      })
  );
});
