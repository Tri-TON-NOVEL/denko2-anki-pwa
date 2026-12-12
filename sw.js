// 電工2種 暗記カード の Service Worker
// ・アプリのファイル（HTML・JS・CSS・manifest）は、ネットにつながればいつもサーバーの最新を使い（開いただけで更新される）、
//   つながらないときだけ保存しておいたものを使う。
// ・カードの画像は変わらないので、保存しておいたものを先に使う。
// sw.js 自体を書き換えたときは、CACHE の番号を上げる（古い保存を消すため）。
const CACHE = "denko2-deck-v9";
const core = ["./","index.html","style.css","deck.js","app.js","manage.js","drive.js","manifest.webmanifest","icon-192.png","icon-512.png"];
const cards = Array.from({length:353}, (_, i) => "cards/" + (6+i*2) + ".webp");
const fresh = url => new Request(url, { cache: "reload" }); // ブラウザーの一時保存を通さずにサーバーから取る

self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(core.map(fresh));
  // cards フォルダは、置いていないサイト（GitHub Pages など）もあるので、あるときだけ入れる
  // （ないときは「設定」→「カード登録」で画像を取り込むか、Driveからカードを読み込む）
  let probe = null;
  try { probe = await fetch(fresh(cards[0])); } catch {}
  if (probe?.ok) {
    for (let i = 0; i < cards.length; i += 24) {
      await Promise.allSettled(cards.slice(i, i + 24).map(async url => {
        const response = await fetch(fresh(url));
        if (response.ok) await cache.put(url, response);
      }));
    }
  }
  await self.skipWaiting();
})()));

self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith("denko2-deck-") && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET" || !request.url.startsWith(self.registration.scope)) return;
  const isCard = new URL(request.url).pathname.includes("/cards/");
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (isCard) {
      const cached = await cache.match(request);
      if (cached) return cached;
      return fetch(request);
    }
    // アプリのファイル：サーバーに変更がないかを確かめてから使う（変わっていなければ 304 で軽い）
    try {
      const response = await fetch(request, { cache: "no-cache" });
      if (response.ok) {
        const key = request.mode === "navigate" ? "index.html" : request;
        await cache.put(key, response.clone());
      }
      return response;
    } catch {
      const cached = await cache.match(request, { ignoreSearch: true }) ||
        (request.mode === "navigate" ? await cache.match("index.html") : null);
      return cached || Response.error();
    }
  })());
});
