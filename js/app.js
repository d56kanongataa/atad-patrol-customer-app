/* Atad Patrol customer app. No framework, no build step.
   Rule: user and backend text only ever goes through textContent / attributes, never innerHTML. */
(function () {
  'use strict';
  var CFG = window.ATAD_CONFIG, D = window.ATAD_DATA, API = window.ATAD_API, T = window.ATAD_T, G = window.ATAD_GOOGLE || {};
  // Place search + barangay lookup: Google when a key is set, otherwise free OpenStreetMap.
  var P = G.on ? G : (window.ATAD_OSM || {});
  if (G.on) G.credit = 'Google';
  var RM = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var STORE_KEY = 'atad.v1';

  /* ------------------------------------------------------------ storage */
  function load() { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; } }
  var saved = load();
  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        lang: LANG, profile: S.profile, recents: S.recents,
        active: S.order && !isFinal(S.order.status) ? { order: S.order, snap: snapshot() } : null
      }));
    } catch (e) { /* private mode: app still works, just forgets */ }
  }

  /* ------------------------------------------------------------ i18n */
  var LANG = saved.lang === 'en' ? 'en' : 'tl';
  function t(k, v) {
    var d = T[k], s = d ? (d[LANG] || d.en) : k;
    if (v) Object.keys(v).forEach(function (x) { s = s.split('{' + x + '}').join(v[x]); });
    return s;
  }

  /* ------------------------------------------------------------ state */
  function blank() {
    return { step: 'home', kind: 'buy', a: null, b: null, sfdo: 'fixed', items: '', list: [], photo: null, grocery: false,
      extra: 0, landmark: '', rider: false, rname: '', rphone: '', pay: 'cash', phone: '', errs: {},
      order: null, busy: false, open: {}, bMode: null, offlineFail: false, pinFor: null, prevStep: null };
  }
  var S = blank();
  // S.open: which optional extras are expanded on the price sheet
  S.profile = saved.profile || { phone: '', verified: false, name: '' };
  S.recents = Array.isArray(saved.recents) ? saved.recents.slice(0, 3) : [];

  /* ------------------------------------------------------------ dom helpers */
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function btn(cls, text, on) {
    var b = el('button', cls, text); b.type = 'button';
    if (on) b.addEventListener('click', on);
    return b;
  }
  var NS = 'http://www.w3.org/2000/svg';
  function ico(name, cls) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', 'ic' + (cls ? ' ' + cls : ''));
    s.setAttribute('aria-hidden', 'true');
    var u = document.createElementNS(NS, 'use');
    u.setAttribute('href', '#i-' + name);
    s.appendChild(u);
    return s;
  }
  function kids(parent) { for (var i = 1; i < arguments.length; i++) if (arguments[i]) parent.appendChild(arguments[i]); return parent; }
  function money(n) { return '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function $(id) { return document.getElementById(id); }

  /* ------------------------------------------------------------ phone */
  function localDigits(v) {
    var d = String(v || '').replace(/\D/g, '');
    if (d.indexOf('63') === 0) d = d.slice(2);
    if (d.charAt(0) === '0') d = d.slice(1);
    return d;
  }
  function e164(raw) { var d = localDigits(raw); return (d.length === 10 && d.charAt(0) === '9') ? '+63' + d : ''; }
  function pretty(ph) { var d = localDigits(ph); return '+63 ' + d.slice(0, 3) + ' ' + d.slice(3, 6) + ' ' + d.slice(6); }

  /* ------------------------------------------------------------ geo + price */
  function hav(a, b) {
    var R = 6371, r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
    var s = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
  }
  function nearestZone(p) {
    var best = null, bd = 1e9;
    D.zones.forEach(function (z) { var d = hav(p, z); if (d < bd) { bd = d; best = z; } });
    return { zone: best, km: bd };
  }
  function quote() {
    if (!S.a || !S.b) return null;
    var zb = D.zone(S.b.zone), za = D.zone(S.a.zone) || nearestZone(S.a).zone;
    var hatid = zb.fixed ? (S.sfdo === 'pasabuy' ? zb.pasabuy : zb.fixed) : S.b.rate;
    var lines = [{ k: 'hatid', label: t('lnHatid'), cap: zb.town + (S.b.brgy ? ' · ' + S.b.brgy : (S.sfdo === 'pasabuy' ? ' · Pasabuy' : ' · Fixed')), amt: hatid }];
    if (S.kind === 'buy' && S.grocery) lines.push({ k: 'grocery', label: t('lnGrocery'), amt: D.addons.grocery });
    if (S.kind === 'buy' && S.extra > 0) lines.push({ k: 'extra', label: t('lnExtra', { n: S.extra }), amt: S.extra * za.storeFee });
    var km = Math.round(hav(S.a, S.b) * 1.35 * 10) / 10;
    var mins = Math.max(8, Math.round(km / 25 * 60) + (S.kind === 'buy' ? 15 : 6));
    return { lines: lines, total: lines.reduce(function (s, l) { return s + l.amt; }, 0), km: km, mins: mins, storeFee: za.storeFee };
  }

  /* ------------------------------------------------------------ map */
  var map = L.map('map', {
    zoomControl: false, attributionControl: true, minZoom: 10, maxZoom: 18,
    maxBounds: [[14.2, 120.1], [16.0, 121.4]], maxBoundsViscosity: 0.8,
    zoomSnap: 0.25, fadeAnimation: !RM, zoomAnimation: !RM, markerZoomAnimation: !RM, tap: false
  }).setView([15.085, 120.765], 12);
  map.attributionControl.setPrefix(false);

  // Drawn base map in the Atad style. It sits under the tiles, so it shows whenever
  // tiles are blocked, slow or offline, and the map never turns into a blank grid.
  map.createPane('drawn').style.zIndex = 150;
  map.createPane('routeP').style.zIndex = 420;
  var drawnR = L.svg({ pane: 'drawn', padding: 0.5 });
  var routeR = L.svg({ pane: 'routeP', padding: 0.5 });
  (function drawBase() {
    var o = { renderer: drawnR, interactive: false };
    function seeded(n) { var x = Math.sin(n * 9301 + 49297) * 233280; return x - Math.floor(x); }
    // rice fields: Pampanga is paddy country
    for (var i = 0; i < 220; i++) {
      var la = 14.93 + seeded(i) * 0.32, lo = 120.62 + seeded(i + 999) * 0.30, s = 0.004 + seeded(i + 77) * 0.006;
      L.rectangle([[la, lo], [la + s * 0.7, lo + s]], Object.assign({ className: 'd-field', weight: 0, fillOpacity: 1 }, o)).addTo(map);
    }
    L.circle([15.2005, 120.7417], Object.assign({ radius: 3200, className: 'd-park', weight: 0, fillOpacity: 1 }, o)).addTo(map);
    [1, 2, 3].forEach(function (k) { L.circle([15.2005, 120.7417], Object.assign({ radius: 3200 - k * 850, className: 'd-contour', fill: false, weight: 1 }, o)).addTo(map); });
    var RIVER = [[14.96, 120.728], [15.02, 120.742], [15.06, 120.752], [15.08, 120.736], [15.14, 120.752], [15.22, 120.744]];
    L.polyline(RIVER, Object.assign({ className: 'd-river', weight: 12, lineCap: 'round', lineJoin: 'round' }, o)).addTo(map);
    var lo2, la2;
    for (lo2 = 120.64; lo2 <= 120.921; lo2 += 0.02) {
      L.polyline([[14.96, lo2], [15.22, lo2]], Object.assign({ className: 'd-case', weight: 6 }, o)).addTo(map);
      L.polyline([[14.96, lo2], [15.22, lo2]], Object.assign({ className: 'd-road', weight: 3.5 }, o)).addTo(map);
    }
    for (la2 = 14.96; la2 <= 15.221; la2 += 0.02) {
      L.polyline([[la2, 120.64], [la2, 120.921]], Object.assign({ className: 'd-case', weight: 6 }, o)).addTo(map);
      L.polyline([[la2, 120.64], [la2, 120.921]], Object.assign({ className: 'd-road', weight: 3.5 }, o)).addTo(map);
    }
    D.zones.forEach(function (z) {
      for (var a = -4; a < 4; a++) for (var b = -4; b < 4; b++) {
        if (a * a + b * b > 15) continue;
        var y = z.lat + a * 0.0032, x = z.lon + b * 0.0032;
        L.rectangle([[y + 0.0004, x + 0.0004], [y + 0.0028, x + 0.0028]], Object.assign({ className: 'd-block', weight: 1, fillOpacity: 1 }, o)).addTo(map);
      }
    });
    // little village clusters at each (approximate) barangay, so a zoomed-in pin isn't on blank paper
    D.brgys.forEach(function (b, n) {
      if (!b.approx) return;
      for (var k = 0; k < 7; k++) {
        var y = b.lat + (seeded(n * 7 + k) - 0.5) * 0.004, x = b.lon + (seeded(n * 7 + k + 500) - 0.5) * 0.004;
        L.rectangle([[y, x], [y + 0.0007, x + 0.0009]], Object.assign({ className: 'd-block', weight: 1, fillOpacity: 1 }, o)).addTo(map);
      }
      L.polyline([[b.lat - 0.004, b.lon - 0.002], [b.lat + 0.004, b.lon + 0.002]], Object.assign({ className: 'd-road', weight: 2.5 }, o)).addTo(map);
    });
    var HWY = [[14.966, 120.646], [15.214, 120.914]];
    L.polyline(HWY, Object.assign({ className: 'd-hwy-case', weight: 11 }, o)).addTo(map);
    L.polyline(HWY, Object.assign({ className: 'd-hwy', weight: 7 }, o)).addTo(map);
  })();

  var tiles = L.tileLayer(CFG.tiles, { maxZoom: 19, attribution: CFG.tileAttribution, crossOrigin: false, className: 'tiles', referrerPolicy: 'strict-origin' });
  var tileErrors = 0;
  tiles.on('tileerror', function () { if (++tileErrors > 3) $('app').classList.add('notiles'); });
  tiles.on('tileload', function () { tileErrors = 0; $('app').classList.remove('notiles'); });
  tiles.addTo(map);
  // Real Google map when a key is configured; OSM + the drawn map stay as the fallback.
  function googleTiles() {
    if (!G.on) return;
    G.tiles(LANG).then(function (u) {
      tiles.setUrl(u); tiles.options.attribution = '';
      $('app').classList.add('gmap');
      gCopy();
    }).catch(function () {});
  }
  var gCopyT = 0;
  function gCopy() {
    if (!$('app').classList.contains('gmap')) return;
    clearTimeout(gCopyT);
    gCopyT = setTimeout(function () {
      G.copyright(map.getBounds(), map.getZoom()).then(function (c) { $('gAttr').textContent = c || 'Google'; }).catch(function () {});
    }, 500);
  }
  map.on('moveend', gCopy);
  googleTiles();

  D.zones.concat([{ town: 'Mt. Arayat', lat: 15.2005, lon: 120.7417, peak: true }]).forEach(function (z) {
    L.marker([z.lat, z.lon], { interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'townlbl' + (z.peak ? ' peak' : ''), html: el('span', null, z.town.toUpperCase()), iconSize: null }) }).addTo(map);
  });

  /* pins: the demo's teardrop, ink stroke, letter, and a name card */
  function pinSvg(letter, which) {
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 34 42'); s.setAttribute('class', 'pinsvg');
    var p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M17 41C17 41 32 25.5 32 15.4A15 15 0 1 0 2 15.4C2 25.5 17 41 17 41Z');
    p.setAttribute('class', 'pin-' + which);
    s.appendChild(p);
    // gloss + shade so the pin reads as a solid, lit object
    var sh = document.createElementNS(NS, 'path');
    sh.setAttribute('d', 'M17 41C17 41 32 25.5 32 15.4A15 15 0 0 0 24 2.2A15 15 0 0 1 26 10C26 22 17 41 17 41Z'); sh.setAttribute('class', 'pin-shade');
    s.appendChild(sh);
    var gl = document.createElementNS(NS, 'ellipse');
    gl.setAttribute('cx', 10.5); gl.setAttribute('cy', 8.5); gl.setAttribute('rx', 5); gl.setAttribute('ry', 3.2); gl.setAttribute('transform', 'rotate(-35 10.5 8.5)'); gl.setAttribute('class', 'pin-gloss');
    s.appendChild(gl);
    var c = document.createElementNS(NS, 'circle'); c.setAttribute('cx', 17); c.setAttribute('cy', 15.4); c.setAttribute('r', 8.5); c.setAttribute('class', 'pin-face');
    s.appendChild(c);
    var tx = document.createElementNS(NS, 'text');
    tx.setAttribute('x', 17); tx.setAttribute('y', 20); tx.setAttribute('text-anchor', 'middle'); tx.setAttribute('class', 'pinletter pl-' + which);
    tx.textContent = letter; s.appendChild(tx);
    return s;
  }
  function pinIcon(which, label) {
    var w = el('div', 'mpin ' + which);
    var drop = el('div', 'mpin-drop');
    drop.appendChild(pinSvg(which === 'a' ? 'A' : 'B', which));
    w.appendChild(drop);
    w.appendChild(el('i', 'mpin-s'));
    if (label) w.appendChild(el('span', 'mpin-l', label));
    return L.divIcon({ className: 'mpin-wrap', html: w, iconSize: [34, 42], iconAnchor: [17, 41] });
  }
  var marks = { a: null, b: null }, markKeys = { a: '', b: '' };
  function setMarker(which, p, label) {
    var key = p ? [p.lat.toFixed(6), p.lon.toFixed(6), label, LANG].join('|') : '';
    if (key === markKeys[which]) return;           // unchanged: keep the element, no re-drop
    if (marks[which]) map.removeLayer(marks[which]);
    marks[which] = p ? L.marker([p.lat, p.lon], { icon: pinIcon(which, label), keyboard: false, interactive: false, zIndexOffset: which === 'a' ? 200 : 100 }).addTo(map) : null;
    markKeys[which] = key;
  }

  /* route: a gentle curve, white casing under cyan, drawn A→B */
  function curve(a, b, bend) {
    var dx = b.lon - a.lon, dy = b.lat - a.lat, k = bend == null ? 0.14 : bend;
    var c = { lat: (a.lat + b.lat) / 2 - dx * k, lon: (a.lon + b.lon) / 2 + dy * k };
    var pts = [];
    for (var i = 0; i <= 32; i++) {
      var t1 = i / 32, u = 1 - t1;
      pts.push({ lat: u * u * a.lat + 2 * u * t1 * c.lat + t1 * t1 * b.lat, lon: u * u * a.lon + 2 * u * t1 * c.lon + t1 * t1 * b.lon });
    }
    return pts;
  }
  function ll(p) { return [p.lat, p.lon]; }
  var routeLayers = [], routeKey = '', routePts = null;
  function drawRoute() {
    var key = S.a && S.b ? [S.a.lat, S.a.lon, S.b.lat, S.b.lon].join(',') : '';
    if (key === routeKey) return;
    routeKey = key;
    routeLayers.forEach(function (l) { map.removeLayer(l); }); routeLayers = [];
    routePts = null;
    if (!key) return;
    routePts = curve(S.a, S.b);
    var latlngs = routePts.map(ll);
    routeLayers.push(L.polyline(latlngs, { renderer: routeR, className: 'route-case', weight: 10, interactive: false }).addTo(map));
    routeLayers.push(L.polyline(latlngs, { renderer: routeR, className: 'route', weight: 5, interactive: false }).addTo(map));
    if (RM) return;
    routeLayers.forEach(function (l) {
      var path = l.getElement(), len = path && path.getTotalLength ? path.getTotalLength() : 0;
      if (!len) return;
      path.style.strokeDasharray = len + ' ' + len;
      path.style.strokeDashoffset = String(len);
      path.getBoundingClientRect();
      path.style.transition = 'stroke-dashoffset .75s cubic-bezier(.65,0,.35,1) .15s';
      path.style.strokeDashoffset = '0';
      setTimeout(function () { path.style.strokeDasharray = ''; path.style.transition = ''; }, 1000);
    });
  }

  /* camera */
  function sheetPad() { return ($('sheet').offsetHeight || 300) + 16; }
  var manual = false, camBusy = false;
  map.on('dragstart', function () { manual = true; showRecenter(); });
  map.on('zoomstart', function () { if (!camBusy) { manual = true; showRecenter(); } });
  function showRecenter() { $('recenterBtn').hidden = !(manual && (S.step === 'price' || S.step === 'ride')); }
  // The fixed pin's tip, in map pixels: the visible strip above the sheet, not the map centre.
  function pinPx() {
    var r = $('centerPin').getBoundingClientRect(), m = map.getContainer().getBoundingClientRect();
    if (!r.width) return L.point(m.width / 2, (m.height - sheetPad()) / 2 + 40);
    return L.point(r.left + r.width / 2 - m.left, r.bottom - m.top - 2);
  }
  function pinLatLng() { var c = map.containerPointToLatLng(pinPx()); return { lat: c.lat, lon: c.lng }; }
  function flyUnder(p, z) {
    var size = map.getSize(), off = pinPx().subtract(size.divideBy(2));
    var c = map.unproject(map.project(ll(p), z).subtract(off), z);
    camBusy = true;
    map.flyTo(c, z, { animate: !RM, duration: 0.68, easeLinearity: 0.2 });
    setTimeout(function () { camBusy = false; }, 760);
  }
  // Centre A and B in the part of the map the customer can actually see: below the top bar
  // (plus a pin's height) and above the sheet. Leaflet's own padding fit breaks when the
  // sheet leaves only a thin strip, so this picks the zoom and centre itself.
  function fitVisible(pts) {
    var size = map.getSize(), sh = $('sheet').offsetHeight || 300, wide = innerWidth >= 640;
    var left = wide ? 460 : 36, right = size.x - 36;
    var bottom = wide ? size.y - 24 : size.y - sh - 14;
    var top = 64 + 48;
    if (bottom - top < 80) top = Math.max(58, bottom - 80);
    // Name cards hang to the right of the pins: keep the widest one on screen too.
    var lab = 0, z, a, b;
    document.querySelectorAll('.mpin-l').forEach(function (e) { lab = Math.max(lab, e.offsetWidth - 20); });
    function box(z) { var r = L.bounds(pts.map(function (p) { return map.project(ll(p), z); })); r.max.x += lab; return r; }
    for (z = 16; z > map.getMinZoom(); z--) {
      a = box(z);
      if (a.max.x - a.min.x <= right - left && a.max.y - a.min.y <= bottom - top) break;
    }
    a = box(z);
    b = a.getCenter().subtract(L.point((left + right) / 2, (top + bottom) / 2).subtract(size.divideBy(2)));
    map.flyTo(map.unproject(b, z), z, { animate: !RM, duration: 0.68 });
  }
  function frame(force) {
    if (manual && !force) return;
    manual = false; showRecenter();
    if (S.step === 'pin' || S.step === 'B') return;
    var pts = [S.a, S.b, S.order && rider ? { lat: rider.getLatLng().lat, lon: rider.getLatLng().lng } : null].filter(Boolean);
    camBusy = true;
    if (pts.length >= 2) {
      fitVisible(pts);
    } else if (pts.length === 1) {
      flyUnder(pts[0], 15.5);
    }
    setTimeout(function () { camBusy = false; }, 760);
  }
  function syncMap() {
    var hideA = S.step === 'pin' && S.pinFor === 'a', hideB = S.step === 'B' || (S.step === 'pin' && S.pinFor === 'b');
    var named = S.step === 'price' || S.step === 'ride';
    setMarker('a', hideA ? null : S.a, S.a && named ? S.a.label : '');
    setMarker('b', hideB ? null : S.b, S.b && named ? (S.b.brgy || S.b.town) : '');
    if (hideA || hideB) { routeLayers.forEach(function (l) { map.removeLayer(l); }); routeLayers = []; routeKey = ''; }
    else drawRoute();
    // No distance chip: it covered the pins on small phones, and distance isn't what the customer pays.
    $('mapChip').hidden = true;
  }

  /* finding a driver: rings from A */
  var pulse = null;
  function setPulse(on) {
    if (pulse) { map.removeLayer(pulse); pulse = null; }
    if (on && S.a) {
      var w = el('div', 'radar'); w.appendChild(el('i')); w.appendChild(el('i')); w.appendChild(el('i'));
      pulse = L.marker(ll(S.a), { icon: L.divIcon({ className: 'radar-wrap', html: w, iconSize: [180, 180], iconAnchor: [90, 90] }), interactive: false, keyboard: false, zIndexOffset: -500 }).addTo(map);
    }
  }

  /* the rider: top-down scooter in logo colours, turns to its heading, leaves a cyan trail */
  var rider = null, riderRot = null, riderEta = null, trail = null, riderAnim = 0, riderLeg = null, riderFrac = 0;
  function riderIcon() {
    var w = el('div', 'rider');
    var rot = el('div', 'rider-rot');
    var s = document.createElementNS(NS, 'svg');
    s.setAttribute('viewBox', '0 0 40 40');
    function p(tag, at) { var e = document.createElementNS(NS, tag); for (var k in at) e.setAttribute(k, at[k]); s.appendChild(e); }
    p('circle', { cx: 20, cy: 20, r: 18, class: 'r-halo' });
    p('rect', { x: 13, y: 22, width: 14, height: 11, rx: 2.5, class: 'r-box' });
    p('rect', { x: 15.5, y: 6, width: 9, height: 22, rx: 4.5, class: 'r-body' });
    p('path', { d: 'M10.5 11.5h19', class: 'r-bar' });
    p('circle', { cx: 20, cy: 17, r: 5.2, class: 'r-helmet' });
    p('path', { d: 'M16.6 14.6a4.6 4.6 0 0 1 6.8 0', class: 'r-visor' });
    rot.appendChild(s);
    riderRot = rot;
    riderEta = el('span', 'rider-eta');
    kids(w, rot, riderEta);
    return L.divIcon({ className: 'rider-wrap', html: w, iconSize: [40, 40], iconAnchor: [20, 20] });
  }
  function legPath(leg) {
    if (leg === 'route') return routePts || curve(S.a, S.b);
    var start = { lat: S.a.lat + 0.009, lon: S.a.lon - 0.011 };
    return curve(start, S.a, -0.18);
  }
  function along(pts, f) {
    if (!along.cache || along.cache.pts !== pts) {
      var acc = [0];
      for (var i = 1; i < pts.length; i++) acc.push(acc[i - 1] + hav(pts[i - 1], pts[i]));
      along.cache = { pts: pts, acc: acc };
    }
    var A = along.cache.acc, total = A[A.length - 1], d = Math.max(0, Math.min(1, f)) * total;
    var j = 1; while (j < A.length - 1 && A[j] < d) j++;
    var seg = A[j] - A[j - 1] || 1, k = (d - A[j - 1]) / seg, p0 = pts[j - 1], p1 = pts[j];
    return { lat: p0.lat + (p1.lat - p0.lat) * k, lon: p0.lon + (p1.lon - p0.lon) * k, p0: p0, p1: p1 };
  }
  function heading(p0, p1) {
    var a = map.latLngToContainerPoint(ll(p0)), b = map.latLngToContainerPoint(ll(p1));
    return Math.atan2(b.x - a.x, a.y - b.y) * 180 / Math.PI;
  }
  function placeRider(pos) {
    if (!rider) {
      rider = L.marker(ll(pos), { icon: riderIcon(), interactive: false, keyboard: false, zIndexOffset: 900 }).addTo(map);
    } else rider.setLatLng(ll(pos));
    if (pos.p0 && riderRot) riderRot.style.transform = 'rotate(' + heading(pos.p0, pos.p1).toFixed(1) + 'deg)';
  }
  function setTrail(pts, f) {
    if (trail) { map.removeLayer(trail); trail = null; }
    if (!pts || f <= 0) return;
    var A = (along(pts, f), along.cache.acc), d = f * A[A.length - 1], out = [];
    for (var i = 0; i < pts.length && A[i] <= d; i++) out.push(ll(pts[i]));
    var cur = along(pts, f); out.push(ll(cur));
    trail = L.polyline(out, { renderer: routeR, className: 'trail', weight: 7, interactive: false }).addTo(map);
  }
  var lastFollow = 0;
  function rideTo(leg, f1, ms, done) {
    if (!S.a || !S.b) return;
    cancelAnimationFrame(riderAnim);
    var pts = legPath(leg);
    var f0 = riderLeg === leg ? riderFrac : (leg === 'route' ? 0 : 0);
    riderLeg = leg;
    if (RM || !ms) {
      riderFrac = f1; placeRider(along(pts, f1)); setTrail(leg === 'route' ? pts : null, f1);
      if (done) done();
      return;
    }
    var t0 = null;
    (function step(now) {
      if (!S.order) return;
      if (t0 === null) t0 = now;
      var k = Math.min(1, (now - t0) / ms), e = k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      riderFrac = f0 + (f1 - f0) * e;
      var pos = along(pts, riderFrac);
      placeRider(pos);
      if (leg === 'route') setTrail(pts, riderFrac);
      if (!manual && now - lastFollow > 350) {
        lastFollow = now;
        map.panInside(ll(pos), { paddingTopLeft: [60, 150], paddingBottomRight: [60, sheetPad() + 30], animate: true, duration: 0.35 });
      }
      if (k < 1) riderAnim = requestAnimationFrame(step); else if (done) done();
    })(performance.now());
  }
  function setEta(text) { if (riderEta) { riderEta.textContent = text || ''; riderEta.hidden = !text; } }
  function clearRide() {
    cancelAnimationFrame(riderAnim);
    setPulse(false);
    if (rider) { map.removeLayer(rider); rider = null; }
    if (trail) { map.removeLayer(trail); trail = null; }
    riderLeg = null; riderFrac = 0;
  }

  /* ------------------------------------------------------------ sheet framework */
  var sheet = $('sheet');
  var lastStep = null;
  function head(title, sub, back) {
    var h = el('div', 'shead');
    if (back) { var b = btn('back', '', back); b.setAttribute('aria-label', t('back')); b.appendChild(ico('back')); h.appendChild(b); }
    var tx = el('div', 'stitle');
    var flow = S.kind === 'buy' ? ['A', 'items', 'B', 'price'] : ['A', 'B', 'price'];
    var at = flow.indexOf(S.step === 'verify' || S.step === 'phone' ? 'price' : S.step);
    if (at > -1) {
      var dots = el('div', 'dots');
      dots.setAttribute('aria-label', t('stepOf', { n: at + 1, m: flow.length }));
      flow.forEach(function (x, i) { dots.appendChild(el('i', i < at ? 'done' : (i === at ? 'now' : ''), String(i + 1))); });
      tx.appendChild(dots);
    }
    tx.appendChild(el('h2', null, title));
    if (sub) tx.appendChild(el('p', null, sub));
    h.appendChild(tx);
    return h;
  }
  function field(label, input, opt, err) {
    var w = el('label', 'field' + (err ? ' bad' : ''));
    var l = el('span', 'flabel', label);
    if (opt) l.appendChild(el('em', null, ' · ' + t('opt')));
    w.appendChild(l); w.appendChild(input);
    if (err) w.appendChild(el('span', 'ferr', err));
    return w;
  }
  function input(type, value, ph, on, attrs) {
    var i = el('input'); i.type = type; i.value = value || ''; if (ph) i.placeholder = ph;
    if (attrs) Object.keys(attrs).forEach(function (k) { i.setAttribute(k, attrs[k]); });
    if (on) i.addEventListener('input', function () { on(i.value, i); });
    return i;
  }

  function render() {
    var stepChanged = S.step !== lastStep;
    var keepScroll = stepChanged ? 0 : sheet.scrollTop;
    var body = el('div', 'sbody' + (stepChanged && !RM ? ' enter' : ''));
    requestAnimationFrame(function () { if (typeof edge === 'function') edge(); });
    var fn = SHEETS[S.step] || SHEETS.home;
    fn(body);
    sheet.replaceChildren(body);
    sheet.scrollTop = keepScroll;
    sheet.className = 'sheet s-' + S.step;
    $('centerPin').hidden = !(S.step === 'pin' || (S.step === 'B' && S.bMode === 'map'));
    $('locateBtn').hidden = !(S.step === 'B' || S.step === 'pin');
    syncMap();
    if (stepChanged) { lastStep = S.step; if (S.step === 'pin' || S.step === 'B') enterFixedPin(); else requestAnimationFrame(function () { frame(false); }); }
    document.documentElement.lang = LANG === 'tl' ? 'tl' : 'en';
    $('offlineTxt').textContent = t('offline');
    $('helpBtn').setAttribute('aria-label', t('helpTitle'));
    $('recenterBtn').setAttribute('aria-label', t('recenter'));
    showRecenter();
    persist();
  }
  function go(step) { if (step !== S.step) manual = false; S.step = step; render(); }

  /* ------------------------------------------------------------ sheets */
  var SHEETS = {};

  SHEETS.home = function (f) {
    f.appendChild(head(t('homeTitle')));
    if (S.order && !isFinal(S.order.status)) {
      var res = btn('resume', '', function () { go('ride'); });
      kids(res, ico('moto'), kids(el('div'), el('b', null, t('st_' + S.order.status, { p: S.a ? S.a.label : '', d: '', m: '' }))), ico('arrow', 'sm'));
      f.appendChild(res);
    }
    var cards = el('div', 'kinds');
    [['buy', 'store', 'kBuy'], ['send', 'box', 'kSend']].forEach(function (k, i) {
      var c = btn('kind', '', function () { S.kind = k[0]; S.grocery = false; S.extra = 0; go('A'); });
      c.style.setProperty('--i', i);
      kids(c, kids(el('span', 'kico'), ico(k[1], 'lg')), el('b', 'ktx', t(k[2])));
      cards.appendChild(c);
    });
    f.appendChild(cards);
  };

  // One menu for everything that is not the order itself.
  SHEETS.help = function (f) {
    f.appendChild(head(t('helpTitle'), null, function () { go(S.helpFrom || 'home'); }));
    var list = el('div', 'helplist');
    function row(icon, label, href, on) {
      var r = href ? el('a', 'hrow') : btn('hrow', '', on);
      if (href) { r.href = href; if (/^https?:/.test(href)) r.rel = 'noopener'; }
      kids(r, kids(el('span', 'hico'), ico(icon)), el('b', null, label));
      list.appendChild(r);
      return r;
    }
    row('phone', t('callBase'), 'tel:' + CFG.basePhone);
    row('msgr', 'Messenger', CFG.messenger).classList.add('msgr');
    if (CFG.email) row('mail', 'Email', 'mailto:' + CFG.email);
    row('ticket', t('seeRates'), null, function () { go('rates'); });
    var o = S.order;
    if (o && (o.status === 'REQUESTED' || o.status === 'DRIVER_ASSIGNED' || o.status === 'NO_DRIVER')) {
      var c = row('x', S.confirmCancel ? t('cancelSure') : t('cancelOrder'), null, function () {
        if (S.confirmCancel) { S.confirmCancel = false; API.cancelOrder(o.id).then(function () { onUpdate({ status: 'CANCELLED' }); go('ride'); }); }
        else { S.confirmCancel = true; render(); setTimeout(function () { S.confirmCancel = false; }, 4000); }
      });
      c.classList.add('danger');
    } else if (S.step !== 'home' && S.helpFrom !== 'home' && S.helpFrom !== 'ride') {
      var st = row('x', t('startOver'), null, function () { resetOrder(); });
      st.classList.add('danger');
    }
    if (S.profile.verified && S.profile.phone) row('user', pretty(S.profile.phone) + ' · ' + t('edit'), null, function () { S.profile.verified = false; S.phone = S.profile.phone; go('phone'); });
    f.appendChild(list);
  };

  SHEETS.rates = function (f) {
    f.appendChild(head(t('ratesTitle'), t('ratesSub', { d: D.effective }), function () { go('help'); }));
    D.zones.forEach(function (z, i) {
      var d = el('details', 'zone'); if (i === 0) d.open = true;
      var s = el('summary'); kids(s, el('b', null, z.town), el('span', 'num', z.fixed ? money(z.pasabuy) + '–' + money(z.fixed) : money(Math.min.apply(null, z.rates.map(function (r) { return r[1]; }))) + '–' + money(Math.max.apply(null, z.rates.map(function (r) { return r[1]; })))));
      d.appendChild(s);
      var ul = el('ul', 'rlist');
      (z.fixed ? [['Fixed rate', z.fixed], ['Pasabuy', z.pasabuy]] : z.rates).forEach(function (r) { ul.appendChild(kids(el('li'), el('span', null, r[0]), el('span', 'num', money(r[1])))); });
      d.appendChild(ul); f.appendChild(d);
    });
    var add = el('ul', 'rlist addons');
    add.appendChild(kids(el('li'), el('span', null, t('lnGrocery')), el('span', 'num', '+' + money(D.addons.grocery))));
    add.appendChild(kids(el('li'), el('span', null, t('extraStana')), el('span', 'num', '+' + money(15))));
    add.appendChild(kids(el('li'), el('span', null, t('extraSm')), el('span', 'num', '+' + money(35))));
    f.appendChild(add);
  };

  function listRow(main, sub, right, on, i) {
    var b = btn('lrow', '', on);
    if (i != null) b.style.setProperty('--i', i);
    kids(b, ico('pin', 'sm'), kids(el('span', 'lt'), el('b', null, main), sub ? el('span', null, sub) : null), right ? el('span', 'num', right) : null);
    return b;
  }

  function afterA() { return S.kind === 'buy' && !S.list.length && !S.photo ? 'items' : (S.b ? 'price' : 'B'); }
  SHEETS.A = function (f) {
    f.appendChild(head(t(S.kind === 'buy' ? 'aTitleBuy' : 'aTitleSend'), null, function () { go(S.a && S.b ? 'price' : 'home'); }));
    var list = el('div', 'list');
    var q = '';
    var inp = input('search', '', t('aPh'), function (v) { q = v; fill(); }, { autocomplete: 'off', enterkeyhint: 'search', 'aria-label': t('aPh') });
    var sw = kids(el('div', 'search'), ico('search', 'sm'), inp);
    f.appendChild(sw);
    // Not every shop is on a map service: let them point at it and say how to get there.
    var notHere = btn('notlisted', '', function () {
      var c = map.getCenter();
      S.a = { label: '', lat: c.lat, lon: c.lng, zone: nearestZone({ lat: c.lat, lon: c.lng }).zone.id, kind: 'other', custom: true, directions: '' };
      S.pinFor = 'a'; S.prevStep = 'A'; go('pin');
    });
    kids(notHere, ico('pin', 'sm'), el('b', null, t('notHere')));
    function pickA(p) {
      S.a = { label: p.label, lat: p.lat, lon: p.lon, zone: p.zone || nearestZone(p).zone.id, kind: p.kind || 'other' };
      S.grocery = S.kind === 'buy' && S.a.kind === 'grocery';
      S.recents = [S.a].concat(S.recents.filter(function (r) { return r.label !== S.a.label; })).slice(0, 3);
      go(afterA());
    }
    function fill() {
      list.replaceChildren();
      var s = q.trim().toLowerCase();
      var pool = s ? D.pickups.filter(function (p) { return (p.label + ' ' + D.zone(p.zone).town).toLowerCase().indexOf(s) > -1; })
        : S.recents.concat(D.pickups.filter(function (p) { return !S.recents.some(function (r) { return r.label === p.label; }); }));
      pool.slice(0, s ? 6 : 4).forEach(function (p, i) {
        list.appendChild(listRow(p.label, null, null, function () { pickA(p); }, i));
      });
      if (s) {
        // Anything typed can be a pickup: the customer pins it, the driver reads the name.
        var custom = btn('lrow custom', '', function () {
          var c = map.getCenter();
          S.a = { label: q.trim().slice(0, 80), lat: c.lat, lon: c.lng, zone: nearestZone({ lat: c.lat, lon: c.lng }).zone.id, kind: 'other', custom: true };
          S.pinFor = 'a'; S.prevStep = 'A'; go('pin');
        });
        kids(custom, ico('pin', 'sm'), kids(el('span', 'lt'), el('b', null, t('useTyped', { q: q.trim().slice(0, 40) }))));
        list.appendChild(custom);
        googleRows(q, list, custom, function (g) { pickA({ label: g.label, lat: g.lat, lon: g.lon }); });
      }
    }
    fill();
    f.appendChild(list);
    f.appendChild(notHere);
  };

  // Drop-off: "Dito sa akin" (GPS) or "Ibang lugar" (search + move the map under the pin).
  // The barangay comes from where the pin is; we only ask when it can't be found.
  // Typed text with no match is kept as the address and the customer places the pin.
  function geocode(p) {
    var local = function () { return D.nearestBrgy(p, CFG.serviceRadiusKm); };
    if (API.reverseGeocode && !API.demo) return API.reverseGeocode(p.lat, p.lon).catch(local);
    if (P.on) return P.names(p.lat, p.lon).then(function (n) { return matchBrgy(n, p); }).catch(local);
    return Promise.resolve(local());
  }
  // The map service's names for a point -> a rate-card entry. Spellings differ ("Santo" / "Sto."),
  // so compare normalised words. null = Google can't say; the customer is asked instead.
  function norm(x) {
    return (x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\b(barangay|brgy\.?|bgy\.?|poblacion|city of|municipality of)\b/g, ' ')
      .replace(/\bsanto\b|\bsto\.?/g, 'sto').replace(/\bsanta\b|\bsta\.?/g, 'sta')
      .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function matchBrgy(n, p) {
    var towns = n.town.map(norm), zone = null;
    D.zones.forEach(function (z) { if (!zone && towns.some(function (tn) { return tn === norm(z.town) || tn.indexOf(norm(z.town)) > -1; })) zone = z; });
    if (!zone) { var nz = nearestZone(p); if (nz.km > CFG.serviceRadiusKm) return null; zone = nz.zone; }
    var list = D.brgys.filter(function (b) { return b.zone === zone.id; });
    if (zone.fixed) return list[0];
    var areas = n.area.map(norm);
    for (var i = 0; i < areas.length; i++) for (var k = 0; k < list.length; k++) if (areas[i] === norm(list[k].brgy)) return list[k];
    return null;
  }
  // Map-service rows under the local ones: shops and places that aren't on our list.
  var gT = 0, gQ = '';
  function googleRows(q, list, beforeEl, onPick) {
    clearTimeout(gT); gQ = q;
    if (!P.on || q.trim().length < 3 || !navigator.onLine) return;
    gT = setTimeout(function () {
      P.search(q.trim(), LANG, pinLatLng()).then(function (rows) {
        if (gQ !== q || !list.isConnected || !rows.length) return;
        rows.forEach(function (r, i) {
          var row = listRow(r.main, r.sub, null, function () {
            row.disabled = true;
            P.place(r.id, r).then(onPick, function () { row.disabled = false; toast(t('gpsFail')); });
          }, i);
          row.classList.add('g');
          list.insertBefore(row, beforeEl || null);
        });
        list.insertBefore(el('p', 'gpow', P.credit), beforeEl || null);
      }).catch(function () {});
    }, 320);
  }
  function setB(b, p, pinned) {
    var z = D.zone(b.zone);
    S.b = { brgy: b.brgy, town: z.town, zone: z.id, rate: b.rate, lat: p.lat, lon: p.lon, gps: !!pinned };
    S.bAsk = false; S.bHint = null;
    go('price');
  }
  function pinBrgy() { return S.bHint || D.nearestBrgy(pinLatLng(), CFG.serviceRadiusKm); }
  SHEETS.B = function (f) {
    if (!S.bMode || (S.bMode === 'gps' && !S.locating)) {
      S.bMode = null;
      f.appendChild(head(t('bTitle'), null, function () { go(S.kind === 'buy' ? 'items' : 'A'); }));
      var here = btn('bigbtn', '', function () { S.bMode = 'gps'; locateMe(); });
      kids(here, ico('cross', 'lg'), kids(el('span', 'lt'), el('b', null, t('bHere'))));
      var other = btn('bigbtn alt', '', function () { S.bMode = 'map'; render(); });
      kids(other, ico('pin', 'lg'), kids(el('span', 'lt'), el('b', null, t('bOther'))));
      f.appendChild(here); f.appendChild(other);
      return;
    }
    if (S.bMode === 'gps') {
      f.appendChild(head(t('bTitle'), null, function () { S.bMode = null; S.locating = false; render(); }));
      f.appendChild(kids(el('p', 'note'), ico('cross', 'sm'), el('span', null, ' ' + t('locating'))));
      return;
    }
    f.appendChild(head(t('bTitle'), null, function () { S.bMode = null; S.bAsk = false; render(); }));
    var res = el('div', 'list');
    var inp = input('search', S.bQuery || '', t('bSearchPh'), function (v) { S.bQuery = v; search(v); }, { autocomplete: 'off', enterkeyhint: 'search', 'aria-label': t('bSearchPh') });
    f.appendChild(kids(el('div', 'search'), ico('search', 'sm'), inp));
    f.appendChild(res);
    if (S.gpsMsg) f.appendChild(el('p', 'note warn', S.gpsMsg));
    var body = el('div');
    f.appendChild(body);
    var ok = btn('cta', t('pinHere'), confirm);
    function confirm() {
      var p = pinLatLng();
      if (S.bHint) { setB(S.bHint, p, true); return; }
      ok.disabled = true;
      geocode(p).then(function (r) {
        if (r) setB(r, p, true);
        else { S.bAsk = true; render(); }
      });
    }
    function idle() {
      body.replaceChildren();
      if (S.bAsk) {
        var z = nearestZone(pinLatLng());
        if (z.km > CFG.serviceRadiusKm) { body.appendChild(el('p', 'note warn', t('noArea'))); body.appendChild(callBaseBtn('ghost wide')); return; }
        body.appendChild(el('p', 'note', t('bAsk')));
        var l = el('div', 'list');
        D.brgys.filter(function (b) { return b.zone === z.zone.id; }).forEach(function (b, i) {
          l.appendChild(listRow(b.brgy || b.town, null, money(b.rate), function () { setB(b, pinLatLng(), true); }, Math.min(i, 8)));
        });
        body.appendChild(l);
        return;
      }
      if (S.open.dir || S.landmark) {
        body.appendChild(field(t('dirLabelB'), input('text', S.landmark, t('landmarkPh'), function (v) { S.landmark = v; }, { maxlength: 140 }), true));
      } else {
        body.appendChild(el('p', 'note', t('bDrag')));
        body.appendChild(kids(el('div', 'minilinks'), btn('link sm', '+ ' + t('dirShort'), function () { S.open.dir = true; render(); })));
      }
      body.appendChild(ok);
    }
    function goTo(p, hint) {
      res.replaceChildren(); inp.value = ''; S.bQuery = '';
      try { inp.blur(); } catch (e) {}
      S.bAsk = false;
      manual = false; flyUnder(p, 16);
      S.bHint = hint || null;
      idle(); pinTag();
    }
    function search(v) {
      res.replaceChildren();
      var q = v.trim(), s = q.toLowerCase();
      if (!s) { idle(); return; }
      body.replaceChildren();
      var n = 0;
      D.brgys.forEach(function (b) {
        if (n < 5 && (b.brgy + ' ' + b.town).toLowerCase().indexOf(s) > -1) {
          res.appendChild(listRow(b.brgy || b.town, b.brgy ? b.town : t('sfdoAny'), money(b.rate), function () { goTo(b, b); }, n++));
        }
      });
      D.pickups.forEach(function (pk) {
        if (n < 6 && pk.label.toLowerCase().indexOf(s) > -1) res.appendChild(listRow(pk.label, D.zone(pk.zone).town, null, function () { goTo(pk, null); }, n++));
      });
      // Not on any list: keep their words as the address, they point at it on the map.
      var own = btn('lrow typed', '', function () {
        S.landmark = q.slice(0, 140); S.open.dir = true;
        goTo(pinLatLng(), null);
      });
      kids(own, ico('pin', 'sm'), kids(el('span', 'lt'), el('b', null, t('useTyped', { q: q.slice(0, 40) })), el('span', null, t('useTypedSub'))));
      res.appendChild(own);
      googleRows(q, res, own, function (g) { if (!S.landmark) S.landmark = g.label.slice(0, 140); goTo(g, null); });
    }
    if (S.bQuery) search(S.bQuery); else idle();
  };

  // Demo builds (and the artifact preview, where the browser refuses location) stand in a
  // sample spot so "Dito sa akin" still shows the flow. Never used when demo is off.
  function getPos(ok, fail, opts) {
    var demo = CFG.demo && CFG.demoGps ? function () { toast(t('demoGps')); ok({ coords: { latitude: CFG.demoGps.lat, longitude: CFG.demoGps.lon } }); } : null;
    if (!navigator.geolocation) { (demo || fail)(null); return; }
    navigator.geolocation.getCurrentPosition(ok, demo || fail, opts);
  }
  function locateMe() {
    if (!navigator.geolocation && !(CFG.demo && CFG.demoGps)) { S.gpsMsg = t('gpsNo'); S.bMode = 'map'; render(); return; }
    S.locating = true; S.gpsMsg = ''; render();
    getPos(function (pos) {
      if (!S.locating || S.step !== 'B') return;
      S.locating = false;
      var p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      S.gps = p; manual = false;
      geocode(p).then(function (r) {
        if (S.step !== 'B') return;
        if (r) { S.bHint = null; setB(r, p, true); return; }
        S.gpsMsg = t('gpsFar'); S.bMode = 'map'; render(); flyUnder(p, 15);
      });
    }, function (err) {
      if (!S.locating) return;
      S.locating = false;
      S.gpsMsg = err && err.code === 1 ? t('gpsDenied') : t('gpsFail');
      S.bMode = 'map';
      render();
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
  }

  SHEETS.pin = function (f) {
    var who = S.pinFor;
    f.appendChild(head(t('pinTitle'), t('pinSub'), function () { go(S.prevStep || 'A'); }));
    var dir = null;
    if (who === 'a' && S.a && S.a.custom) {
      dir = el('textarea', 'dirbox'); dir.rows = 2; dir.maxLength = 200; dir.placeholder = t('dirPhA');
      dir.value = S.a.directions || S.a.label || '';
      dir.addEventListener('input', function () { S.errs.dir = ''; });
      f.appendChild(field(t('dirLabelA'), dir, false, S.errs.dir));
    }
    var ok = btn('cta', t('pinHere'), function () {
      var c = pinLatLng();
      if (who === 'a') {
        if (dir) {
          var txt = dir.value.trim();
          if (!txt) { S.errs.dir = t('dirErr'); render(); return; }
          S.errs.dir = '';
          S.a.directions = txt; S.a.label = txt.split(/[,.\n]/)[0].trim().slice(0, 60) || t('pinnedPlace');
        }
        S.a = S.a || { label: t('pinnedPlace'), kind: 'other', custom: true };
        S.a.lat = c.lat; S.a.lon = c.lon; S.a.zone = nearestZone(S.a).zone.id;
        go(afterA());
      } else {
        S.b.lat = c.lat; S.b.lon = c.lon; S.b.gps = true; go('price');
      }
    });
    f.appendChild(ok);
  };
  function enterFixedPin() {
    var cp = $('centerPin'), which = S.step === 'B' ? 'b' : S.pinFor;
    cp.className = 'centerpin ' + which;
    cp.replaceChildren(el('span', 'cp-tag'), pinSvg(which === 'a' ? 'A' : 'B', which), el('i', 'cp-shadow'));
    var p = S.step === 'B' ? (S.b || S.gps || S.a) : (S.pinFor === 'a' ? S.a : S.b);
    requestAnimationFrame(function () { if (p) flyUnder(p, S.step === 'B' ? 15.5 : 17); pinTag(); });
  }
  function pinTag() {
    var tag = document.querySelector('#centerPin .cp-tag');
    if (!tag) return;
    if (S.step === 'B' && P.on && !S.bHint) {
      // The map service answers on moveend; while moving, show the town only.
      var zt = nearestZone(pinLatLng());
      tag.textContent = zt.km > CFG.serviceRadiusKm ? t('outside') : zt.zone.town;
      return;
    }
    if (S.step === 'B') {
      var b = pinBrgy();
      tag.textContent = b ? (b.brgy || b.town) + ' · ₱' + b.rate : t('outside');
      return;
    }
    var z = nearestZone(pinLatLng());
    tag.textContent = z.km > CFG.serviceRadiusKm ? t('outside') : z.zone.town;
  }
  var gTagT = 0;
  map.on('moveend', function () {
    if (!P.on || S.step !== 'B' || S.bMode !== 'map' || S.bHint) return;
    clearTimeout(gTagT);
    gTagT = setTimeout(function () {
      var p = pinLatLng();
      geocode(p).then(function (r) {
        var tag = document.querySelector('#centerPin .cp-tag');
        if (!r || !tag || S.step !== 'B') return;
        var now = pinLatLng();
        if (Math.abs(now.lat - p.lat) + Math.abs(now.lon - p.lon) > 1e-6) return;
        tag.textContent = (r.brgy || r.town) + ' · ₱' + r.rate;
      });
    }, 700);
  });
  // A hand drag means the pin, not the search pick, decides the barangay.
  map.on('dragstart', function () { if (S.step === 'B') { S.bHint = null; if (S.bAsk) { S.bAsk = false; render(); } } });
  map.on('move', function () { if (S.step === 'B' || S.step === 'pin') pinTag(); });
  // Tap a spot to put the pin there. Outside these two screens a tap changes nothing:
  // a confirmed location only changes through "Dito".
  map.on('click', function (e) {
    var picking = (S.step === 'B' && S.bMode === 'map') || S.step === 'pin';
    if (!picking) return;
    if (S.step === 'B') { S.bHint = null; if (S.bAsk) { S.bAsk = false; render(); } }
    manual = false; flyUnder({ lat: e.latlng.lat, lon: e.latlng.lng }, Math.max(map.getZoom(), 15));
  });

  // "Tama ba?": the order read back as one sentence, one price, one button.
  // Optional extras stay behind "May iba pa?".
  SHEETS.price = function (f) {
    var q = quote();
    S.open = S.open || {};
    f.appendChild(head(t('confirmTitle'), null, function () { S.bMode = S.bMode || 'map'; go('B'); }));

    var where = S.b.brgy ? S.b.brgy + ', ' + S.b.town : S.b.town;
    var what = S.items.trim() || (S.photo ? t('whatPhoto') : (S.kind === 'buy' ? t('whatList') : t('whatParcel')));
    var sent = el('p', 'sentence');
    var parts = t(S.kind === 'buy' ? 'sentBuy' : 'sentSend').split(/(\{[a-z]\})/);
    // Each bold part is its own edit button: tap the thing to change it.
    function part(cls, text, to) { var b = btn('sp ' + cls, text, function () { if (to === 'B') S.bMode = null; go(to); }); b.setAttribute('aria-label', t('change') + ': ' + text); return b; }
    parts.forEach(function (p) {
      if (p === '{w}') sent.appendChild(S.kind === 'buy' ? part('sw', what, 'items') : el('b', 'sw', what));
      else if (p === '{a}') sent.appendChild(part('sa', S.a.label, 'A'));
      else if (p === '{b}') sent.appendChild(part('sb', where, 'B'));
      else if (p) sent.appendChild(document.createTextNode(p));
    });
    f.appendChild(sent);

    if (S.b.zone === 'sfdo') {
      var seg = el('div', 'seg2');
      [['fixed', D.zone('sfdo').fixed, t('sfdoFixed')], ['pasabuy', D.zone('sfdo').pasabuy, t('sfdoPasabuy')]].forEach(function (o) {
        var b = btn('opt' + (S.sfdo === o[0] ? ' on' : ''), '', function () { S.sfdo = o[0]; render(); });
        b.setAttribute('aria-pressed', S.sfdo === o[0]);
        kids(b, el('b', null, '₱' + o[1]), el('span', null, o[2]));
        seg.appendChild(b);
      });
      f.appendChild(seg);
    }

    var tk = el('div', 'bigprice');
    var tot = el('b', 'num', money(q.total));
    kids(tk, kids(el('div'), el('span', 'bp-l', t('youPay')), S.kind === 'buy' ? el('small', 'bp-items', t('plusItemsShort')) : null), tot);
    f.appendChild(tk);
    if (S.lastTotal !== q.total) { countUp(tot, q.total, S.lastTotal); S.lastTotal = q.total; }

    // payment: cash is already chosen
    var pay = el('div', 'seg2 pay');
    pay.setAttribute('role', 'group'); pay.setAttribute('aria-label', t('payLabel'));
    [['cash', 'Cash'], ['gcash', 'GCash']].forEach(function (o) {
      var b = btn('opt' + (S.pay === o[0] ? ' on' : ''), '', function () { S.pay = o[0]; render(); });
      b.setAttribute('aria-pressed', S.pay === o[0]);
      if (S.pay === o[0]) b.appendChild(ico('check', 'sm'));
      b.appendChild(el('span', null, o[1]));
      pay.appendChild(b);
    });
    f.appendChild(pay);
    if (S.pay === 'gcash') f.appendChild(el('p', 'note tiny', t('gcashNote')));

    // extras
    var more = btn('link sm morelink', (S.open.more ? '− ' : '+ ') + t('more'), function () { S.open.more = !S.open.more; render(); });
    more.setAttribute('aria-expanded', !!S.open.more);
    f.appendChild(more);
    if (S.open.more) {
      var box = el('div', 'morebox');
      var bd = el('ul', 'breakdown');
      q.lines.forEach(function (l) { bd.appendChild(kids(el('li'), el('span', null, l.k === 'hatid' ? t('lnHatid') + ' · ' + l.cap : l.label), el('b', 'num', money(l.amt)))); });
      if (S.kind === 'buy') bd.appendChild(kids(el('li'), el('span', null, t('plusItems', { c: money(CFG.goodsCap).replace('.00', '') })), el('b', null, '')));
      box.appendChild(bd);
      if (S.kind === 'send') box.appendChild(field(t('sendLabel'), input('text', S.items, t('sendPh'), function (v) { S.items = v; }, { maxlength: 200 }), true));
      box.appendChild(field(t('landmark'), input('text', S.landmark, t('landmarkPh'), function (v) { S.landmark = v; }, { maxlength: 140 }), true));
      if (S.kind === 'buy') {
        var gr = el('label', 'check');
        var gcb = el('input'); gcb.type = 'checkbox'; gcb.checked = S.grocery;
        gcb.addEventListener('change', function () { S.grocery = gcb.checked; render(); });
        kids(gr, gcb, el('span', null, t('lnGrocery') + ' +₱' + D.addons.grocery));
        box.appendChild(gr);
        var ex = el('div', 'stepper');
        ex.appendChild(el('span', null, t('extraStores', { f: '₱' + q.storeFee })));
        var minus = btn('iconbtn sm', '−', function () { S.extra = Math.max(0, S.extra - 1); render(); });
        var plus = btn('iconbtn sm', '+', function () { S.extra = Math.min(3, S.extra + 1); render(); });
        minus.setAttribute('aria-label', '−'); plus.setAttribute('aria-label', '+');
        minus.disabled = S.extra === 0; plus.disabled = S.extra === 3;
        kids(ex, kids(el('span', 'stp'), minus, el('b', 'num', String(S.extra)), plus));
        box.appendChild(ex);
      }
      var rc = el('label', 'check');
      var rcb = el('input'); rcb.type = 'checkbox'; rcb.checked = S.rider;
      rcb.addEventListener('change', function () { S.rider = rcb.checked; render(); });
      kids(rc, rcb, el('span', null, t('rider')));
      box.appendChild(rc);
      if (S.rider) {
        box.appendChild(field(t('riderName'), input('text', S.rname, '', function (v) { S.rname = v; }, { autocomplete: 'off', maxlength: 60 }), false, S.errs.rname));
        box.appendChild(field(t('riderPhone'), phoneInput(S.rphone, function (v) { S.rphone = v; }), false, S.errs.rphone));
      }
      var pinb = btn('link sm', S.b.gps ? t('pinExact') : t('pinApprox'), function () { S.pinFor = 'b'; S.prevStep = 'price'; go('pin'); });
      box.appendChild(pinb);
      f.appendChild(box);
    }

    if (S.offlineFail) f.appendChild(offlineCard());
    var cta = btn('cta', '', submit);
    cta.disabled = S.busy;
    kids(cta, el('span', null, S.busy ? t('sending') : t('ctaGo')), el('b', 'num', money(q.total)));
    f.appendChild(kids(el('div', 'ctabar'), cta));
  };

  // Pabili only: what to buy, as big as possible. Typing or a photo, either is fine.
  // Pabili list: one line per item, quantity 1 to start, -/+ to change. S.items stays the
  // plain-text version ("Coke 1.5L x2, ...") that the sentence, the SMS and the backend read.
  var QTY_MAX = 99;
  var QUICK = ['Bigas', 'Itlog', 'Tinapay', 'Kape', 'Asukal', 'Mantika', 'Coke 1.5L', 'Tubig'];
  function listText() { return S.list.map(function (it) { return it.name + ' \u00d7' + it.qty + (it.note ? ' (' + it.note + ')' : ''); }).join(', '); }
  function findItem(name) { return S.list.filter(function (it) { return it.name.toLowerCase() === name.toLowerCase(); })[0]; }
  // A pasted or typed list ("bigas, itlog" or one per line) becomes one line per item.
  function addItem(text) {
    var added = false;
    text.split(/[,;\n]+/).forEach(function (name) {
      name = name.replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!name) return;
      var same = findItem(name);
      if (same) same.qty = Math.min(QTY_MAX, same.qty + 1); else S.list.push({ name: name, qty: 1, note: '' });
      added = true;
    });
    S.items = listText();
    return added;
  }
  SHEETS.items = function (f) {
    f.appendChild(head(t('itemsTitle'), null, function () { go('A'); }));
    var w = el('div', 'field itembox' + (S.errs.items ? ' bad' : ''));
    // A form, so the phone keyboard's Enter / Go adds the line.
    var form = el('form', 'additem');
    var inp = el('input', 'addin'); inp.type = 'text'; inp.maxLength = 80; inp.placeholder = t('itemsPh');
    inp.setAttribute('aria-label', t('itemsTitle')); inp.setAttribute('enterkeyhint', 'enter'); inp.autocomplete = 'off';
    var add = el('button', 'addbtn', t('addItem')); add.type = 'submit';
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (addItem(inp.value)) { inp.value = ''; S.errs.items = ''; w.classList.remove('bad'); drawList(true); }
      inp.focus();
    });
    kids(form, inp, add);
    if (S.photo) {
      var th = btn('thumb', '', function () { URL.revokeObjectURL(S.photo.url); S.photo = null; render(); });
      th.setAttribute('aria-label', t('photoRemove'));
      var img = el('img'); img.src = S.photo.url; img.alt = t('photoAlt');
      kids(th, img, ico('x', 'sm'));
      form.appendChild(th);
    } else {
      var lab = el('label', 'cam'); lab.title = t('photoAdd');
      var fi = el('input'); fi.type = 'file'; fi.accept = 'image/*'; fi.className = 'vh'; fi.setAttribute('aria-label', t('photoAdd'));
      fi.addEventListener('change', function () { if (fi.files && fi.files[0]) shrink(fi.files[0]); });
      kids(lab, ico('camera'), fi);
      form.appendChild(lab);
    }
    w.appendChild(form);
    var quick = el('div', 'quick'); quick.setAttribute('aria-label', t('quickAdd'));
    w.appendChild(quick);
    var ul = el('ul', 'ilist'); ul.setAttribute('aria-live', 'polite');
    w.appendChild(ul);
    if (S.errs.items) w.appendChild(el('span', 'ferr', S.errs.items));
    f.appendChild(w);

    // Redraws only the list, so the keyboard stays up while adding.
    function drawList(added) {
      S.items = listText();
      quick.textContent = '';
      QUICK.filter(function (q) { return !findItem(q); }).forEach(function (q) {
        quick.appendChild(btn('qchip', '+ ' + q, function () { addItem(q); S.errs.items = ''; w.classList.remove('bad'); drawList(true); }));
      });
      ul.textContent = '';
      if (!S.list.length) { ul.appendChild(el('li', 'ihint', t('itemsHint'))); return; }
      S.list.forEach(function (it, i) {
        var li = el('li', 'irow' + (added && i === S.list.length - 1 ? ' new' : ''));
        var name = btn('iname', it.name, function () { editRow(li, it); });
        name.setAttribute('aria-label', t('itemEdit') + ': ' + it.name);
        var less = btn('qbtn', '', function () {
          if (it.qty > 1) it.qty--; else S.list.splice(S.list.indexOf(it), 1);
          drawList();
        });
        if (it.qty > 1) { less.textContent = '\u2212'; less.setAttribute('aria-label', t('qtyLess') + ': ' + it.name); }
        else { less.appendChild(ico('trash')); less.classList.add('del'); less.setAttribute('aria-label', t('itemRemove') + ': ' + it.name); }
        var n = el('span', 'qty', String(it.qty)); n.setAttribute('aria-label', t('qtyLabel') + ' ' + it.qty);
        var more = btn('qbtn', '+', function () { it.qty = Math.min(QTY_MAX, it.qty + 1); drawList(); });
        more.setAttribute('aria-label', t('qtyMore') + ': ' + it.name);
        more.disabled = it.qty >= QTY_MAX;
        var top = kids(el('div', 'itop'), name, kids(el('div', 'step'), less, n, more));
        // Note: hidden until asked for, then a small line under the item.
        var note = it.note ? btn('inote', it.note, function () { editNote(li, it); }) : btn('link sm addnote', '+ ' + t('noteAdd'), function () { editNote(li, it); });
        note.setAttribute('aria-label', (it.note ? t('noteEdit') : t('noteAdd')) + ': ' + it.name);
        ul.appendChild(kids(li, top, note));
      });
    }
    function editNote(li, it) {
      var e = el('input', 'nedit'); e.type = 'text'; e.maxLength = 120; e.value = it.note || ''; e.placeholder = t('notePh');
      e.setAttribute('aria-label', t('noteAdd') + ': ' + it.name); e.setAttribute('enterkeyhint', 'done');
      var done = false;
      function save() { if (done) return; done = true; it.note = e.value.replace(/\s+/g, ' ').trim(); drawList(); }
      e.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); save(); } if (ev.key === 'Escape') { done = true; drawList(); } });
      e.addEventListener('blur', save);
      li.replaceChild(e, li.lastChild);
      e.focus();
    }
    function editRow(li, it) {
      var e = el('input', 'iedit'); e.type = 'text'; e.maxLength = 80; e.value = it.name; e.setAttribute('aria-label', t('itemEdit'));
      e.setAttribute('enterkeyhint', 'done');
      var done = false;
      function save() {
        if (done) return; done = true;
        var v = e.value.replace(/\s+/g, ' ').trim();
        if (v) it.name = v; else S.list.splice(S.list.indexOf(it), 1);
        drawList();
      }
      e.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); save(); } if (ev.key === 'Escape') { done = true; drawList(); } });
      e.addEventListener('blur', save);
      var top = li.firstChild; top.replaceChild(e, top.firstChild);
      e.focus(); e.select();
    }
    drawList();

    f.appendChild(kids(el('div', 'ctabar'), btn('cta', t('next'), function () {
      addItem(inp.value);   // typed but not added yet: keep it rather than lose it
      if (!S.list.length && !S.photo) { S.errs.items = t('itemsErr'); render(); return; }
      go(S.b ? 'price' : 'B');
    })));
  };


  function phoneInput(v, on) {
    var w = el('span', 'phonein');
    var i = input('tel', v, '917 555 1234', on, { inputmode: 'tel', autocomplete: 'tel-national', maxlength: 16 });
    kids(w, el('span', 'cc', '+63'), i);
    return w;
  }

  function countUp(node, to, from) {
    if (RM || from == null) { node.textContent = money(to); return; }
    var t0 = null, a = from;
    requestAnimationFrame(function stepf(now) {
      if (t0 === null) t0 = now;
      var k = Math.min(1, (now - t0) / 420), e = 1 - Math.pow(1 - k, 3);
      node.textContent = money(Math.round(a + (to - a) * e));
      if (k < 1) requestAnimationFrame(stepf);
    });
  }

  // Phone photos are 3–8 MB; a weak connection needs ~150 KB.
  function shrink(file) {
    if (!/^image\//.test(file.type)) return;
    var url = URL.createObjectURL(file), img = new Image();
    img.onload = function () {
      var max = 1280, k = Math.min(1, max / Math.max(img.width, img.height));
      var c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(function (blob) {
        if (!blob) return;
        S.photo = { blob: blob, url: URL.createObjectURL(blob) };
        render();
      }, 'image/jpeg', 0.72);
    };
    img.onerror = function () { URL.revokeObjectURL(url); toast(t('photoBad')); };
    img.src = url;
  }

  function validate() {
    var e = {};
    if (S.rider) {
      if (!S.rname.trim()) e.rname = t('riderNameErr');
      if (!e164(S.rphone)) e.rphone = t('phoneBad');
    }
    S.errs = e;
    return Object.keys(e).length === 0;
  }

  function submit() {
    if (S.busy) return;
    if (!validate()) {
      render();
      if (S.errs.rname || S.errs.rphone) { S.open.more = true; render(); }
      var bad = sheet.querySelector('.field.bad input');
      if (bad) { bad.focus(); bad.scrollIntoView({ block: 'center', behavior: RM ? 'auto' : 'smooth' }); }
      return;
    }
    if (!navigator.onLine) { S.offlineFail = true; render(); return; }
    if (!(S.profile.verified && S.profile.phone)) { go('phone'); return; }
    place();
  }

  // First order only: the number gets its own screen, so the order screen stays short.
  SHEETS.phone = function (f) {
    f.appendChild(head(t('phoneTitle'), null, function () { go('price'); }));
    var pi = phoneInput(S.phone, function (v) { S.phone = v; S.errs.phone = ''; });
    pi.classList.add('big');
    pi.querySelector('input').setAttribute('aria-label', t('phoneTitle'));
    var w = el('div', 'field' + (S.errs.phone ? ' bad' : ''));
    w.appendChild(pi);
    if (S.errs.phone) w.appendChild(el('span', 'ferr', S.errs.phone));
    f.appendChild(w);
    if (S.offlineFail) f.appendChild(offlineCard());
    var cta = btn('cta', S.busy ? t('sending') : t('sendCode'), function () {
      if (S.busy) return;
      if (!e164(S.phone)) { S.errs.phone = t('phoneBad'); render(); return; }
      if (!navigator.onLine) { S.offlineFail = true; render(); return; }
      // Busy state on the button only: re-rendering would rebuild the field and bounce the keyboard.
      S.busy = true; cta.textContent = t('sending'); cta.disabled = true;
      API.sendOtp(e164(S.phone)).then(function () { S.busy = false; S.code = ''; S.codeErr = ''; go('verify'); }, netFail);
    });
    cta.disabled = S.busy;
    f.appendChild(kids(el('div', 'ctabar'), cta));
    setTimeout(function () { try { pi.querySelector('input').focus({ preventScroll: true }); } catch (e) {} }, 300);
  };
  function netFail() { S.busy = false; S.offlineFail = true; render(); }

  SHEETS.verify = function (f) {
    f.appendChild(head(t('verifyTitle'), t('verifySub', { p: pretty(S.phone) }), function () { go('phone'); }));
    var i = input('text', S.code, '••••', function (v, n) {
      S.code = v.replace(/\D/g, '').slice(0, 4); n.value = S.code; S.codeErr = '';
      if (S.code.length === 4) check();
    }, { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 4, class: 'otp', 'aria-label': t('codeLabel') });
    var cells = el('div', 'otpcells'); cells.setAttribute('aria-hidden', 'true');
    for (var k = 0; k < 4; k++) cells.appendChild(el('span', 'cell'));
    function paint() {
      [].forEach.call(cells.children, function (c, n) {
        c.textContent = S.code[n] || '';
        c.classList.toggle('full', n < S.code.length);
        c.classList.toggle('cur', n === Math.min(S.code.length, 3) && document.activeElement === i);
      });
    }
    i.addEventListener('input', paint); i.addEventListener('focus', paint); i.addEventListener('blur', paint);
    var box = kids(el('label', 'otpbox' + (S.busy ? ' busy' : '')), cells, i);
    var cw = el('div', 'field' + (S.codeErr ? ' bad' : '')); cw.appendChild(box);
    setTimeout(paint, 260);
    if (S.codeErr) cw.appendChild(el('span', 'ferr', S.codeErr));
    f.appendChild(cw);
    if (API.demo) f.appendChild(kids(el('p', 'demochip'), el('span', null, t('demoHint'))));
    f.appendChild(btn('link sm', t('resend'), function () { API.sendOtp(e164(S.phone)); toast(t('resent')); }));
    if (!S.busy) setTimeout(function () { try { i.focus({ preventScroll: true }); } catch (e) {} }, 250);
    function check() {
      if (S.busy || S.code.length !== 4) return;
      // Close the keyboard once and show progress in place, with no re-render until the result.
      S.busy = true; i.blur(); box.classList.add('busy');
      API.verifyOtp(e164(S.phone), S.code).then(function (r) {
        S.busy = false;
        if (!r || !r.ok) { S.codeErr = t('verifyBad'); S.code = ''; render(); return; }
        S.profile.phone = e164(S.phone); S.profile.verified = true;
        place();
      }, netFail);
    }
  };

  function buildOrder(q) {
    return {
      kind: S.kind,                       // 'buy' (pabili) | 'send' (padala)
      pickup: { label: S.a.label, lat: S.a.lat, lon: S.a.lon, zone: S.a.zone, directions: S.a.directions || '' },
      dropoff: { barangay: S.b.brgy, town: S.b.town, zone: S.b.zone, lat: S.b.lat, lon: S.b.lon, pinned: !!S.b.gps, landmark: S.landmark.trim() },
      items: S.items.trim(), list: S.kind === 'buy' ? S.list.map(function (it) { return { name: it.name, qty: it.qty, note: it.note || '' }; }) : [], photo: S.photo ? S.photo.blob : null,
      sfdoMode: S.b.zone === 'sfdo' ? S.sfdo : null,
      lines: q.lines.map(function (l) { return { k: l.k, amt: l.amt }; }),
      total: q.total,                     // estimate: the backend re-prices from its own rate table
      goodsCap: S.kind === 'buy' ? CFG.goodsCap : 0,
      pay: S.pay,
      customerPhone: S.profile.phone,
      receiver: S.rider ? { name: S.rname.trim(), phone: e164(S.rphone) } : null,
      lang: LANG
    };
  }

  function place() {
    var q = quote();
    S.busy = true; S.offlineFail = false;
    if (S.step !== 'verify') render();   // verify already shows its own progress
    API.createOrder(buildOrder(q)).then(function (r) {
      S.busy = false;
      S.order = { id: r.id, code: r.code, status: 'REQUESTED', total: q.total, created: Date.now(), driver: null, eta: null };
      if (S.photo) { URL.revokeObjectURL(S.photo.url); S.photo = null; }
      go('ride');
      watch();
    }, netFail);
  }

  var unwatch = null, noDriverTimer = 0;
  function watch() {
    if (unwatch) unwatch();
    clearTimeout(noDriverTimer);
    noDriverTimer = setTimeout(function () {
      if (S.order && S.order.status === 'REQUESTED') onUpdate({ status: 'NO_DRIVER' });
    }, CFG.noDriverAfterMs);
    unwatch = API.watchOrder(S.order.id, onUpdate);
  }
  function onUpdate(u) {
    if (!S.order) return;
    var prev = S.order.status;
    S.order.status = u.status;
    if (u.driver) S.order.driver = u.driver;
    if (u.etaMin != null) S.order.eta = u.etaMin;
    if (u.status !== 'REQUESTED') clearTimeout(noDriverTimer);
    rideMap(prev);
    if (S.step === 'ride' || S.step === 'home') render(); else persist();
  }
  function rideMap(prev) {
    var st = S.order.status, anim = prev !== null && prev !== st;
    setPulse(st === 'REQUESTED');
    if (!S.a || !S.b) return;
    if (st === 'DRIVER_ASSIGNED') rideTo('approach', 0.6, anim ? 5000 : 0);
    else if (st === 'AT_PICKUP') rideTo('approach', 1, anim ? 2200 : 0);
    else if (st === 'PICKED_UP') rideTo('route', 0, 0);
    else if (st === 'OUT') rideTo('route', 0.7, anim ? 6500 : 0);
    else if (st === 'DELIVERED') rideTo('route', 1, anim ? 2600 : 0, function () {
      var m = marks.b && marks.b.getElement(); if (m) m.classList.add('arrived');
      setEta('');
    });
    else if (st === 'CANCELLED' || st === 'NO_DRIVER') clearRide();
    if (st === 'DRIVER_ASSIGNED' || st === 'OUT') setEta('~' + (S.order.eta || 5) + ' min');
    else if (st === 'AT_PICKUP' || st === 'PICKED_UP') setEta(t('etaPickup'));
    if (anim && (st === 'DRIVER_ASSIGNED' || st === 'OUT')) setTimeout(function () { frame(false); }, 60);
  }

  var TRACK = ['REQUESTED', 'DRIVER_ASSIGNED', 'AT_PICKUP', 'PICKED_UP', 'OUT', 'DELIVERED'];
  function isFinal(s) { return s === 'DELIVERED' || s === 'CANCELLED'; }

  // Tracking, kept to three things: what is happening, who is coming, the code.
  var ST_ICON = { REQUESTED: 'search', NO_DRIVER: 'phone', DRIVER_ASSIGNED: 'moto', AT_PICKUP: 'store', PICKED_UP: 'box', OUT: 'moto', DELIVERED: 'check', CANCELLED: 'x' };
  SHEETS.ride = function (f) {
    var o = S.order;
    if (!o) { go('home'); return; }
    var st = o.status;
    var tv = { p: S.a ? S.a.label : '', d: o.driver ? o.driver.name : '', m: o.eta || '5' };
    var hero = el('div', 'hero st-' + st);
    kids(hero, kids(el('span', 'hero-ic'), ico(ST_ICON[st] || 'moto', 'lg')), kids(el('div', 'hero-tx'), el('h2', null, t('st_' + st, tv)), el('p', null, t('sub_' + st, tv))));
    f.appendChild(hero);

    var idx = TRACK.indexOf(st);
    var tr = el('ol', 'track' + (st === 'NO_DRIVER' ? ' warn' : '') + (st === 'CANCELLED' ? ' dead' : ''));
    tr.setAttribute('aria-label', t('st_' + st));
    TRACK.slice(1).forEach(function (s, i) { tr.appendChild(el('li', i < idx ? 'on' : (i === idx ? 'now' : ''))); });
    f.appendChild(tr);

    if (st === 'NO_DRIVER') {
      f.appendChild(kids(el('div', 'acts2'), callBaseBtn('cta'), smsBaseBtn('ghost')));
      f.appendChild(btn('ghost wide', t('keepTrying'), function () { S.order.status = 'REQUESTED'; watch(); render(); setPulse(true); }));
    }

    if (o.driver && !isFinal(st)) {
      var d = el('div', 'driver' + (S.driverShown === o.id ? '' : ' new'));
      S.driverShown = o.id;
      var ava = el('div', 'ava', o.driver.name.split(/\s+/).map(function (w) { return w.charAt(0); }).join('').slice(0, 2).toUpperCase());
      var call = el('a', 'callbtn'); call.href = 'tel:' + o.driver.phone; call.setAttribute('aria-label', t('call') + ' ' + o.driver.name);
      kids(call, ico('phone'), el('span', null, t('call')));
      kids(d, ava, kids(el('div', 'dt'), el('b', null, o.driver.name), el('span', 'plate num', o.driver.plate)), call);
      f.appendChild(d);
    }

    if (!isFinal(st)) {
      var code = el('div', 'code');
      kids(code, el('span', null, t('codeSay')), el('strong', 'num', o.code));
      f.appendChild(code);
      f.appendChild(msgrBtn('ghost wide'));
    }

    if (isFinal(st)) {
      var sum = el('div', 'summary');
      kids(sum, el('span', 'num', o.id), el('span', null, money(o.total) + ' · ' + (S.pay === 'gcash' ? 'GCash' : 'Cash')));
      f.appendChild(sum);
      if (st === 'DELIVERED') f.appendChild(el('p', 'thanks', t('thanks')));
      f.appendChild(btn('cta', t('newOrder'), function () { resetOrder(); }));
      return;
    }
  };

  function callBaseBtn(cls) {
    var a = el('a', cls); a.href = 'tel:' + CFG.basePhone;
    kids(a, ico('phone', 'sm'), el('span', null, t('callBase')));
    return a;
  }
  function smsBody() {
    if (!S.a || !S.b) return 'Atad Patrol order';
    var q = quote();
    return ['Atad Patrol ' + (S.kind === 'buy' ? 'PABILI' : 'PADALA'),
      'Kukunin: ' + (S.a.directions || S.a.label),
      'Ihahatid: ' + (S.b.brgy ? S.b.brgy + ', ' : '') + S.b.town + (S.landmark ? ' (' + S.landmark.trim() + ')' : ''),
      S.items.trim() ? 'Items: ' + S.items.trim() : '',
      'Hatid: ' + money(q.total) + ' · ' + (S.pay === 'gcash' ? 'GCash' : 'Cash'),
      S.rider ? 'Tatanggap: ' + S.rname.trim() + ' ' + S.rphone : '',
      'Tel: ' + (S.profile.phone || e164(S.phone) || '')].filter(Boolean).join('\n');
  }
  // Opens the Page's Messenger chat with the order already typed in (m.me ?text=); the customer taps Send.
  // Sending with no tap needs the Messenger Platform Send API on a server, not this page.
  function msgrBtn(cls) {
    var a = el('a', cls); a.target = '_blank'; a.rel = 'noopener';
    a.href = CFG.messenger + '?text=' + encodeURIComponent((S.order ? 'Order ' + S.order.id + '\n' : '') + smsBody());
    kids(a, ico('msgr', 'sm'), el('span', null, t('msgrOrder')));
    return a;
  }
  function smsBaseBtn(cls) {
    var a = el('a', cls);
    // iOS wants "&body", Android accepts "?body"; "?" works on both in current versions.
    a.href = 'sms:' + CFG.basePhone + '?body=' + encodeURIComponent(smsBody());
    kids(a, ico('sms', 'sm'), el('span', null, t('textBase')));
    return a;
  }
  function offlineCard() {
    var c = el('div', 'offcard');
    kids(c, kids(el('div', 'oh'), ico('wifi', 'sm'), el('b', null, t('offTitle'))), smsBaseBtn('cta ink'));
    return c;
  }

  function resetOrder() {
    if (unwatch) { unwatch(); unwatch = null; }
    clearTimeout(noDriverTimer);
    clearRide();
    if (S.photo) URL.revokeObjectURL(S.photo.url);
    var keep = { profile: S.profile, recents: S.recents };
    S = blank(); S.profile = keep.profile; S.recents = keep.recents;
    manual = false;
    go('home');
    map.flyTo([15.085, 120.765], 12, { animate: !RM, duration: 0.6 });
  }

  function snapshot() {
    return { kind: S.kind, a: S.a, b: S.b, pay: S.pay, sfdo: S.sfdo, items: S.items, landmark: S.landmark };
  }

  /* ------------------------------------------------------------ toast, offline */
  var toastT = 0;
  // Messages already on screen were written in the old language: swap each for its twin.
  function relang(was) {
    function sw(v) {
      if (!v) return v;
      for (var k in T) if (T[k][was] === v) return t(k);
      return v;
    }
    S.gpsMsg = sw(S.gpsMsg); S.codeErr = sw(S.codeErr);
    Object.keys(S.errs || {}).forEach(function (k) { S.errs[k] = sw(S.errs[k]); });
    if (S.a && S.a.custom && T.pinnedPlace[was] === S.a.label) S.a.label = t('pinnedPlace');
  }
  function toast(msg) {
    var n = $('toast'); n.textContent = msg; n.hidden = false; n.classList.remove('out');
    clearTimeout(toastT); toastT = setTimeout(function () { n.classList.add('out'); setTimeout(function () { n.hidden = true; }, 250); }, 2600);
  }
  function netState() { $('offline').hidden = navigator.onLine; }
  window.addEventListener('online', function () { netState(); if (S.offlineFail) { S.offlineFail = false; render(); } });
  window.addEventListener('offline', netState);

  /* ------------------------------------------------------------ chrome */
  $('helpBtn').addEventListener('click', function () {
    if (S.step === 'help' || S.step === 'rates') { go(S.helpFrom || 'home'); return; }
    S.helpFrom = S.step; S.confirmCancel = false; go('help');
  });
  $('homeBtn').addEventListener('click', function () { if (S.step !== 'ride') go('home'); });
  var langEl = $('lang');
  function syncLang() {
    langEl.style.setProperty('--i', LANG === 'en' ? 1 : 0);
    langEl.querySelectorAll('button').forEach(function (b) { var on = b.getAttribute('data-l') === LANG; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
  }
  langEl.querySelectorAll('button').forEach(function (b) {
    b.addEventListener('click', function () { var was = LANG; LANG = b.getAttribute('data-l'); relang(was); syncLang(); render(); if (was !== LANG) googleTiles(); });
  });
  $('locateBtn').addEventListener('click', function () {
    if (S.step === 'B' && S.bMode !== 'map') { locateMe(); return; }
    getPos(function (p) { S.bHint = null; manual = false; flyUnder({ lat: p.coords.latitude, lon: p.coords.longitude }, 16); },
      function () { toast(t('gpsFail')); }, { timeout: 10000, maximumAge: 60000 });
  });
  $('locateBtn').setAttribute('aria-label', 'GPS');
  $('recenterBtn').addEventListener('click', function () { manual = false; frame(true); });

  // Re-frame when the sheet changes height (keyboard, content), unless the user took the map.
  // Fade the sheet's bottom edge only while there is more to scroll to.
  function edge() { sheet.classList.toggle('more', sheet.scrollHeight - sheet.clientHeight - sheet.scrollTop > 8); }
  sheet.addEventListener('scroll', edge, { passive: true });
  if (window.ResizeObserver) {
    var lastH = 0;
    new ResizeObserver(function () {
      var h = sheet.offsetHeight;
      edge();
      document.documentElement.style.setProperty('--sheet-h', h + 'px');
      if (Math.abs(h - lastH) > 8) { lastH = h; frame(false); }
    }).observe(sheet);
  }


  /* ------------------------------------------------------------ boot */
  syncLang(); netState();
  if (saved.active && saved.active.order) {
    var sn = saved.active.snap || {};
    S.kind = sn.kind || 'buy'; S.a = sn.a; S.b = sn.b; S.pay = sn.pay || 'cash'; S.sfdo = sn.sfdo || 'fixed'; S.items = sn.items || ''; S.landmark = sn.landmark || '';
    S.order = saved.active.order; S.step = 'ride';
    render(); watch(); rideMap(null);
  } else {
    render();
  }

  var splash = $('splash');
  function hideSplash() { if (!splash) return; splash.classList.add('out'); var s = splash; splash = null; setTimeout(function () { s.remove(); }, 450); }
  try { if (sessionStorage.getItem('atad.splash')) hideSplash(); sessionStorage.setItem('atad.splash', '1'); } catch (e) {}
  if (splash) { splash.addEventListener('click', hideSplash); setTimeout(hideSplash, RM ? 300 : 1250); }

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () { navigator.serviceWorker.register('sw.js').catch(function () {}); });
  }
})();
