/* SmartClean Dostava — service worker. Koda: z mreže (no-cache), brez povezave ali ob napaki strežnika (5xx)
   iz predpomnilnika; pisave in slike cache-first. Klici na Supabase, karte, iskanje naslovov in poti gredo
   vedno mimo (druga izvora). */
var CACHE = 'sc-dostava';
var JEDRO = ['./', './index.html', './dostava.js', './dostava.css', './tema.js', './portal.css', './supabase.js', './config.js', './manifest.json',
  './vendor/maplibre-gl-csp.js', './vendor/maplibre-gl-csp-worker.js', './vendor/maplibre-gl.css',
  './fonts/archivo-latin-wght-normal.woff2', './fonts/archivo-latin-ext-wght-normal.woff2', './fonts/playfair-display-latin-700-normal.woff2'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return Promise.all(JEDRO.map(function (u) { return fetch(u, { cache: 'no-cache' }).then(function (r) { if (r.ok) return c.put(u, r); }).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (/\.(woff2?|png|svg|ico)$/i.test(url.pathname)) {
    e.respondWith(caches.match(req).then(function (h) { return h || fetch(req).then(function (r) { if (r.ok) { var c = r.clone(); caches.open(CACHE).then(function (k) { k.put(req, c); }).catch(function () {}); } return r; }); }));
    return;
  }
  var nav = req.mode === 'navigate';
  var shranjena = function () { return caches.match(req, { ignoreSearch: true }).then(function (h) { return h || (nav ? caches.match('./index.html') : null); }); };
  // šibek signal na cesti: stran brez odgovora v 2,5 s se odpre iz predpomnilnika (nova se shrani, ko prispe)
  e.respondWith(new Promise(function (ok) {
    var gotovo = false, ura = setTimeout(function () { shranjena().then(function (h) { if (h && !gotovo) { gotovo = true; ok(h); } }); }, 2500);
    fetch(req, { cache: 'no-cache' }).then(function (r) {
      if (r.ok && !url.search) { var c = r.clone(); caches.open(CACHE).then(function (k) { k.put(req, c); }).catch(function () {}); }
      if (gotovo) return;
      if (r.status >= 500) return shranjena().then(function (h) { gotovo = true; clearTimeout(ura); ok(h || r); });
      gotovo = true; clearTimeout(ura); ok(r);
    }).catch(function () {
      shranjena().then(function (h) { if (gotovo) return; gotovo = true; clearTimeout(ura); ok(h || Response.error()); });
    });
  }));
});
