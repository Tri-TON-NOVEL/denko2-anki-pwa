const CACHE = "denko2-deck-v7";
const core = ["./","index.html","style.css","deck.js","app.js","manage.js","drive.js","manifest.webmanifest","icon-192.png","icon-512.png"];
const cards = Array.from({length:353}, (_, i) => "cards/" + (6+i*2) + ".webp");
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(core);
  // cards フォルダは、置いていないサイト（GitHub Pages など）もあるので、取れたものだけを入れる
  // （そのときは「設定」で画像を取り込むか、Driveからカードを読み込む）
  let probe = null;
  try { probe = await fetch(cards[0], { cache: "no-cache" }); } catch {}
  if (probe?.ok) for (let i = 0; i < cards.length; i += 24) {
    const results = await Promise.allSettled(cards.slice(i, i + 24).map(async url => {
      const response = await fetch(url, { cache: "no-cache" });
      if (response.ok) await cache.put(url, response);
      return response.ok;
    }));

  }
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith("denko2-deck-") && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || !event.request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(event.request);
    if (cached) return cached;
    if (event.request.mode === "navigate") {
      try { return await fetch(event.request); } catch { return (await cache.match("index.html")) || Response.error(); }
    }
    return fetch(event.request);
  })());
});
