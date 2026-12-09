/* The seam between this page and dispatch (Takeaway Pacific later).
   A real backend sets window.ATAD_BACKEND before app.js loads, with the same
   five functions. Every function returns a Promise; watchOrder returns an unsubscribe.

   createOrder(order)            -> { id, code }      order shape: see app.js buildOrder()
   watchOrder(id, onUpdate)      -> unsubscribe()     onUpdate({ status, driver?, etaMin? })
   cancelOrder(id)               -> { ok }
   sendOtp(phoneE164)            -> { ok }
   verifyOtp(phoneE164, code)    -> { ok }
   reverseGeocode(lat, lon)      -> { brgy, town, zone, rate } | null  (barangay at a point; server side for real)
   placeSearch(query)            -> [{ label, lat, lon }]   (optional; local list is used first)

   Statuses: REQUESTED, NO_DRIVER, DRIVER_ASSIGNED, AT_PICKUP, PICKED_UP, OUT, DELIVERED, CANCELLED */
(function () {
  'use strict';
  var cfg = window.ATAD_CONFIG || {};
  if (window.ATAD_BACKEND && !cfg.demo) { window.ATAD_API = window.ATAD_BACKEND; return; }

  var params = new URLSearchParams(location.search);
  // ?demo=fast or #fast (hash works where the query string is dropped, e.g. the preview link)
  var mode = params.get('demo') || location.hash.slice(1);
  var noDriver = mode === 'nodriver';
  var fast = mode === 'fast';
  var orders = {};
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function r4() { return String(Math.floor(1000 + Math.random() * 9000)); }

  var DRIVER = { name: 'Jun R.', vehicle: 'Honda Click · Pula', plate: '123 ABC', phone: '+639000000001', rating: '4.9' };
  var FLOW = [['DRIVER_ASSIGNED', 6000], ['AT_PICKUP', 9000], ['PICKED_UP', 8000], ['OUT', 6000], ['DELIVERED', 10000]];

  window.ATAD_API = {
    demo: true,
    createOrder: function (o) {
      var id = 'SD-' + r4();
      orders[id] = { o: o, status: 'REQUESTED', subs: [], timers: [] };
      return wait(700).then(function () { return { id: id, code: r4() }; });
    },
    watchOrder: function (id, cb) {
      var rec = orders[id];
      if (!rec) {
        // Page was reopened: demo orders do not survive reloads, so finish gracefully.
        setTimeout(function () { cb({ status: 'DELIVERED', driver: DRIVER }); }, 300);
        return function () {};
      }
      rec.subs.push(cb);
      setTimeout(function () { cb({ status: rec.status }); }, 0);
      if (!rec.started) {
        rec.started = true;
        if (noDriver) {
          rec.timers.push(setTimeout(function () { emit(rec, { status: 'NO_DRIVER' }); }, fast ? 1500 : 5000));
        } else {
          var t = 0, eta = 9;
          FLOW.forEach(function (s) {
            t += fast ? 900 : s[1];
            rec.timers.push(setTimeout(function () {
              eta = Math.max(1, eta - 2);
              emit(rec, { status: s[0], driver: DRIVER, etaMin: eta });
            }, t));
          });
        }
      }
      return function () { rec.subs = rec.subs.filter(function (f) { return f !== cb; }); };
    },
    cancelOrder: function (id) {
      var rec = orders[id];
      if (rec) { rec.timers.forEach(clearTimeout); emit(rec, { status: 'CANCELLED' }); }
      return wait(300).then(function () { return { ok: true }; });
    },
    sendOtp: function () { return wait(500).then(function () { return { ok: true }; }); },
    verifyOtp: function (p, code) { return wait(400).then(function () { return { ok: code === '1234' }; }); },
    reverseGeocode: function (lat, lon) {
      var C = window.ATAD_CONFIG || {};
      return wait(250).then(function () { return window.ATAD_DATA.nearestBrgy({ lat: lat, lon: lon }, C.serviceRadiusKm); });
    },
    placeSearch: function () { return Promise.resolve([]); }
  };
  function emit(rec, u) { rec.status = u.status; rec.subs.forEach(function (f) { f(u); }); }
})();
