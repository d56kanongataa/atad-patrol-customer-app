/* Google Maps Platform, used only when config.googleMapsKey is set. Without a key (or
   without signal) the app keeps the OpenStreetMap / drawn map and the local place list.

   APIs to enable on the key: Map Tiles API, Places API (New), Geocoding API.
   Restrict the key to the site's domain (HTTP referrers) and to those three APIs:
   a browser key is always visible to visitors, so the restrictions are what protect it. */
(function () {
  'use strict';
  var C = window.ATAD_CONFIG || {}, KEY = (C.googleMapsKey || '').trim();
  var BOX = { low: { latitude: 14.85, longitude: 120.5 }, high: { latitude: 15.35, longitude: 121.0 } };
  var G = { on: !!KEY };
  window.ATAD_GOOGLE = G;
  if (!KEY) return;

  function j(r) { if (!r.ok) throw new Error('google ' + r.status); return r.json(); }
  function uuid() {
    var a = new Uint8Array(16); crypto.getRandomValues(a);
    return Array.prototype.map.call(a, function (b) { return (b + 256).toString(16).slice(1); }).join('');
  }
  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k) || 'null'); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }

  // Map Tiles API: one session (about two weeks), styled toward the Atad palette.
  var STYLES = [
    { featureType: 'landscape', elementType: 'geometry', stylers: [{ color: '#eaf4fa' }] },
    { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#bfe6f8' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#d6eefa' }] },
    { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#d9efe2' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#4a5e73' }] }
  ];
  G.tiles = function (lang) {
    var cached = store('atad.gtile');
    if (cached && cached.lang === lang && cached.exp > Date.now() + 864e5) return Promise.resolve(url(cached.s));
    return fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(KEY), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mapType: 'roadmap', language: lang === 'en' ? 'en-US' : 'fil', region: 'PH', styles: STYLES })
    }).then(j).then(function (r) {
      store('atad.gtile', { s: r.session, lang: lang, exp: Number(r.expiry) * 1000 });
      return url(r.session);
    });
    function url(s) { return 'https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=' + encodeURIComponent(s) + '&key=' + encodeURIComponent(KEY); }
  };
  // Attribution text the Map Tiles API asks us to show for the current view.
  G.copyright = function (b, z) {
    var s = (store('atad.gtile') || {}).s;
    if (!s) return Promise.resolve('');
    var q = 'session=' + encodeURIComponent(s) + '&key=' + encodeURIComponent(KEY) + '&zoom=' + z +
      '&north=' + b.getNorth() + '&south=' + b.getSouth() + '&east=' + b.getEast() + '&west=' + b.getWest();
    return fetch('https://tile.googleapis.com/tile/v1/viewport?' + q).then(j).then(function (r) { return r.copyright || ''; });
  };

  // Places API (New). One session token covers a run of keystrokes and the pick that ends it.
  var token = null;
  G.search = function (q, lang) {
    token = token || uuid();
    return fetch('https://places.googleapis.com/v1/places:autocomplete', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': KEY },
      body: JSON.stringify({ input: q, sessionToken: token, includedRegionCodes: ['ph'], locationRestriction: { rectangle: BOX }, languageCode: lang === 'en' ? 'en' : 'fil' })
    }).then(j).then(function (r) {
      return (r.suggestions || []).filter(function (s) { return s.placePrediction; }).slice(0, 5).map(function (s) {
        var p = s.placePrediction, f = p.structuredFormat || {};
        return { id: p.placeId, main: (f.mainText || p.text || {}).text || '', sub: (f.secondaryText || {}).text || '' };
      });
    });
  };
  G.place = function (id) {
    var t = token; token = null;
    return fetch('https://places.googleapis.com/v1/places/' + encodeURIComponent(id) + (t ? '?sessionToken=' + t : ''), {
      headers: { 'X-Goog-Api-Key': KEY, 'X-Goog-FieldMask': 'location,displayName,formattedAddress' }
    }).then(j).then(function (r) {
      return { label: (r.displayName || {}).text || r.formattedAddress || '', address: r.formattedAddress || '', lat: r.location.latitude, lon: r.location.longitude };
    });
  };

  // Geocoding API: every place name Google gives for a point (barangay, town, province...).
  G.names = function (lat, lon) {
    return fetch('https://maps.googleapis.com/maps/api/geocode/json?latlng=' + lat + ',' + lon + '&language=en&key=' + encodeURIComponent(KEY))
      .then(j).then(function (r) {
        if (r.status !== 'OK') throw new Error('geocode ' + r.status);
        var names = { area: [], town: [] };
        (r.results || []).slice(0, 4).forEach(function (res) {
          (res.address_components || []).forEach(function (c) {
            var ty = c.types || [];
            if (ty.indexOf('locality') > -1 || ty.indexOf('administrative_area_level_3') > -1) names.town.push(c.long_name);
            else if (ty.indexOf('country') < 0 && ty.indexOf('administrative_area_level_1') < 0 && ty.indexOf('administrative_area_level_2') < 0) names.area.push(c.long_name);
          });
        });
        return names;
      });
  };
})();
