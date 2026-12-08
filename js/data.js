/* Atad Patrol data. Rates are copied from the published rate card
   (effective 2026-03-10). Coordinates are APPROXIMATE town/landmark centres
   and must be checked before launch; they only drive the map and ETA, never the price. */
(function () {
  'use strict';
  var Z = [
    { id: 'stana', town: 'Sta. Ana', lat: 15.0939, lon: 120.7681, storeFee: 15, rates: [
      ['San Joaquin', 40], ['San Juan', 40], ['San Jose', 40], ['Sta. Maria', 40], ['San Pedro', 40],
      ['Sta. Lucia', 40], ['San Bartolome', 40], ['San Nicolas', 40], ['Santiago', 40], ['Quenabuan', 40],
      ['San Agustin', 40], ['San Roque', 50], ['Sto. Rosario', 50], ['San Pablo', 60], ['San Pablo Muzon', 70]] },
    { id: 'candaba', town: 'Candaba', lat: 15.0933, lon: 120.8283, storeFee: 35, rates: [
      ['Mandasig Control', 60], ['Mandasig Mauli', 70], ['Pasig', 60], ['Lanang', 60], ['Dalan Laun', 60],
      ['Talipapa', 70], ['Paralaya', 80], ['Buas', 80], ['San Agustin', 80], ['Pansinao', 80],
      ['Bambang', 100], ['Gulap', 120], ['Talang', 190]] },
    { id: 'sanluis', town: 'San Luis', lat: 15.0390, lon: 120.7910, storeFee: 35, rates: [
      ['San Sebastian', 80], ['Sta. Monica', 80], ['San Agustin', 80], ['Sto. Tomas', 80], ['Sta. Catalina', 80],
      ['Sta. Cruz', 80], ['Sta. Lucia', 80], ['Sta. Rita', 80], ['San Carlos', 80], ['Sto. Rosario', 80],
      ['San Nicolas', 110], ['San Isidro', 140], ['San Juan', 140]] },
    { id: 'arayat', town: 'Arayat', lat: 15.1497, lon: 120.7700, storeFee: 35, rates: [
      ['San Nicolas', 60], ['Mesulo', 60], ['Cacutud', 70], ['Plazang Luma', 70], ['Paralaya', 80],
      ['Guemasan', 80], ['Gatiawin', 90], ['Camba', 90], ['Baño', 90], ['Suclayin', 90]] },
    { id: 'mexico', town: 'Mexico', lat: 15.0647, lon: 120.7197, storeFee: 35, rates: [
      ['Sto. Domingo', 40], ['San Roque', 50], ['Pelco', 50], ['Sta. Maria', 50], ['San Patricio', 70],
      ['San Pablo', 80], ['Piring', 80], ['Laug', 80], ['San Nicolas', 80], ['Sto. Rosario', 140]] },
    // San Fernando has no barangay list: one fixed rate, or the cheaper pasabuy (shared run).
    { id: 'sfdo', town: 'San Fernando', lat: 15.0286, lon: 120.6898, storeFee: 35, fixed: 165, pasabuy: 125, rates: [] }
  ];

  var BRGYS = [];
  Z.forEach(function (z) {
    z.rates.forEach(function (r) { BRGYS.push({ brgy: r[0], zone: z.id, town: z.town, rate: r[1] }); });
    if (z.fixed) BRGYS.push({ brgy: '', zone: z.id, town: z.town, rate: z.fixed, lat: z.lat, lon: z.lon });
  });
  // PLACEHOLDER points: no barangay centres yet. Each town's barangays are spread on a
  // spiral round the town centre, cheaper (nearer) first, so the demo pin can name one.
  // Replace with real centres or boundaries; price still comes from the card, never from these.
  Z.forEach(function (z) {
    var list = BRGYS.filter(function (b) { return b.zone === z.id && b.brgy; })
      .sort(function (a, b) { return a.rate - b.rate; });
    list.forEach(function (b, i) {
      var r = 0.006 + 0.0045 * Math.sqrt(i), a = i * 2.39996;
      b.lat = z.lat + r * Math.sin(a); b.lon = z.lon + r * Math.cos(a); b.approx = true;
    });
  });
  function km(a, b) {
    var R = 6371, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lon - a.lon) * Math.PI / 180;
    var h = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // Nearest rate-card entry to a point, or null when outside every town's reach.
  function nearestBrgy(p, maxKm) {
    var best = null, d = Infinity;
    BRGYS.forEach(function (b) { var k = km(p, b); if (k < d) { d = k; best = b; } });
    return d <= (maxKm || 9) ? best : null;
  }

  // kind: 'grocery' pre-ticks the groceries/palengke add-on for pabili.
  var PICKUPS = [
    { label: 'Sta. Ana Public Market', zone: 'stana', kind: 'grocery', lat: 15.0950, lon: 120.7668 },
    { label: 'Sta. Ana Municipal Hall', zone: 'stana', kind: 'other', lat: 15.0935, lon: 120.7685 },
    { label: 'Candaba Public Market', zone: 'candaba', kind: 'grocery', lat: 15.0930, lon: 120.8275 },
    { label: 'San Luis Public Market', zone: 'sanluis', kind: 'grocery', lat: 15.0395, lon: 120.7905 },
    { label: 'Arayat Public Market', zone: 'arayat', kind: 'grocery', lat: 15.1502, lon: 120.7695 },
    { label: 'Mexico Public Market', zone: 'mexico', kind: 'grocery', lat: 15.0650, lon: 120.7200 },
    { label: 'SM City Pampanga', zone: 'sfdo', kind: 'grocery', lat: 15.0520, lon: 120.6990 },
    { label: 'SM City San Fernando Downtown', zone: 'sfdo', kind: 'grocery', lat: 15.0300, lon: 120.6880 }
  ];

  window.ATAD_DATA = {
    effective: '2026-03-10',
    zones: Z,
    brgys: BRGYS,
    pickups: PICKUPS,
    addons: { grocery: 35 },
    nearestBrgy: nearestBrgy,
    zone: function (id) { for (var i = 0; i < Z.length; i++) if (Z[i].id === id) return Z[i]; return null; }
  };
})();
