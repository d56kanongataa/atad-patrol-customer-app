/* Free place search and barangay lookup from OpenStreetMap data. No key needed.
   Search: Photon (komoot), made for search-as-you-type. Barangay at a point: Nominatim reverse.
   Both public servers are "fair use" (Nominatim: at most 1 request a second, no autocomplete),
   so this file throttles and caches. For real volume, point the URLs in config.js at a paid
   or self-hosted Photon/Nominatim; nothing else changes. */
(function () {
  'use strict';
  var C = window.ATAD_CONFIG || {};
  var PHOTON = C.photonUrl || 'https://photon.komoot.io';
  var NOMI = C.nominatimUrl || 'https://nominatim.openstreetmap.org';
  var O = { on: C.osmPlaces !== false, credit: 'OpenStreetMap' };
  window.ATAD_OSM = O;
  if (!O.on) return;

  function j(r) { if (!r.ok) throw new Error('osm ' + r.status); return r.json(); }
  // Nominatim asks for an identifying Referer; the page itself sends none.
  // Weak signal: give up after a few seconds and let the app fall back.
  function get(u, ms) {
    var c = window.AbortController ? new AbortController() : null, t = c && setTimeout(function () { c.abort(); }, ms || 5000);
    return fetch(u, { referrerPolicy: 'strict-origin', signal: c && c.signal }).then(function (r) { clearTimeout(t); return j(r); });
  }

  O.search = function (q, lang, near) {
    var u = PHOTON + '/api/?limit=6&q=' + encodeURIComponent(q) + '&bbox=120.5,14.85,121.0,15.35' +
      (near ? '&lat=' + near.lat.toFixed(4) + '&lon=' + near.lon.toFixed(4) : '');
    return get(u, 4000).then(function (r) {
      return (r.features || []).filter(function (f) { return f.properties && f.properties.name; }).slice(0, 5).map(function (f) {
        var p = f.properties, c = f.geometry.coordinates;
        var sub = [p.street, p.district || p.locality, p.city || p.county].filter(Boolean)
          .filter(function (x, i, a) { return a.indexOf(x) === i && x !== p.name; }).join(', ');
        return { id: p.osm_type + p.osm_id, main: p.name, sub: sub, lat: c[1], lon: c[0] };
      });
    });
  };
  // Search results already carry coordinates: no second call.
  O.place = function (id, row) { return Promise.resolve({ label: row.main, address: row.sub, lat: row.lat, lon: row.lon }); };

  // One reverse lookup a second at most, answers cached per ~10 m.
  var cache = {}, last = 0, chain = Promise.resolve();
  O.names = function (lat, lon) {
    var k = lat.toFixed(4) + ',' + lon.toFixed(4);
    if (cache[k]) return Promise.resolve(cache[k]);
    var run = chain.then(function () {
      var gap = Math.max(0, last + 1100 - Date.now());
      return new Promise(function (r) { setTimeout(r, gap); });
    }).then(function () {
      last = Date.now();
      return get(NOMI + '/reverse?format=jsonv2&zoom=16&addressdetails=1&accept-language=en&lat=' + lat + '&lon=' + lon, 5000);
    }).then(function (r) {
      var a = r.address || {};
      var n = {
        area: [a.village, a.suburb, a.quarter, a.neighbourhood, a.hamlet, a.city_district, a.residential].filter(Boolean),
        town: [a.town, a.city, a.municipality].filter(Boolean)
      };
      cache[k] = n;
      return n;
    });
    chain = run.catch(function () {});
    return run;
  };
})();
