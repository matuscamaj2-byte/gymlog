/* GymLog – service worker
   Stratégia: najprv cache (okamžité spustenie aj bez signálu),
   na pozadí sa stiahne novšia verzia a použije sa pri ďalšom otvorení. */

const PREFIX = 'gymlog-';
const CACHE = PREFIX + 'v10';

// Zámerne './' a nie 'index.html': Cloudflare Pages presmerúva /index.html na /
// a presmerovanú odpoveď prehliadač pri otvorení stránky z cache odmietne.
const SHELL = './';
const ASSETS = [
  SHELL,
  './manifest.json',
  './font.woff2',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(ASSETS.map(url => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Maž len staré cache tejto aplikácie, nie iných stránok na rovnakej doméne.
    const old = (await caches.keys()).filter(k => k.startsWith(PREFIX) && k !== CACHE);
    await Promise.all(old.map(k => caches.delete(k)));
    await self.clients.claim();
    // Pri prechode zo staršej verzie sa otvorená aplikácia sama načíta nanovo.
    // Rozpísaný tréning aj časovač sú uložené, takže sa nič nestratí.
    if (old.length) {
      for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url).catch(() => {});
    }
  })());
});

async function refresh(cache, key) {
  const response = await fetch(key, { cache: 'no-cache' });
  if (response.ok && !response.redirected && response.type === 'basic') {
    const old = key === SHELL ? await cache.match(key) : null;
    await cache.put(key, response.clone());
    // Zmenila sa stránka: otvorená aplikácia ponúkne tlačidlo Obnoviť.
    if (old && await old.text() !== await response.clone().text()) {
      for (const client of await self.clients.matchAll()) client.postMessage('update');
    }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (new URL(request.url).origin !== self.location.origin) return;

  // Každé otvorenie aplikácie dostane rovnakú stránku, aj s parametrami v adrese.
  const key = request.mode === 'navigate' ? SHELL : request.url;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    const update = refresh(cache, key);

    if (cached) {
      event.waitUntil(update.catch(() => {})); // offline je v poriadku
      return cached;
    }
    return update.catch(() => new Response('Si offline a tento súbor ešte nie je uložený.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' }
    }));
  })());
});
