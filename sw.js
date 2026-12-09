/* Offline shell + a small tile cache. Bump VERSION on every deploy. */
var VERSION = 'atad-v12';
var SHELL = ['./', 'index.html', 'css/app.css', 'js/config.js', 'js/osm.js', 'js/google.js', 'js/data.js', 'js/i18n.js', 'js/adapter.js', 'js/app.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'img/logo-240.webp', 'img/logo-480.webp', 'img/icon-192.png', 'manifest.webmanifest'];
var TILES = 'atad-tiles-v1', TILE_MAX = 400;

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION && k !== TILES; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.hostname === 'tile.openstreetmap.org') { e.respondWith(tile(req)); return; }
  if (url.origin !== location.origin) return;
  // Network first for the page so deploys show up; cache first for versioned assets.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then(function (r) { var c = r.clone(); caches.open(VERSION).then(function (k) { k.put('index.html', c); }); return r; })
      .catch(function () { return caches.match('index.html'); }));
    return;
  }
  e.respondWith(caches.match(req).then(function (hit) { return hit || fetch(req); }));
});
function tile(req) {
  return caches.open(TILES).then(function (c) {
    return c.match(req).then(function (hit) {
      var net = fetch(req).then(function (r) {
        if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); trim(c); }
        return r;
      });
      if (hit) { net.catch(function () {}); return hit; }
      return net;
    });
  });
}
function trim(c) {
  c.keys().then(function (k) { if (k.length > TILE_MAX) c.delete(k[0]); });
}
