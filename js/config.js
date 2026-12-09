/* Per-deployment settings. No secrets belong here: this file is public. */
window.ATAD_CONFIG = {
  demo: true,                       // true = simulated orders; false = use window.ATAD_BACKEND
  demoGps: { lat: 15.0780, lon: 120.7599 }, // demo only: stand-in spot when GPS is refused (Sta. Ana)
  basePhone: '+639505825677',       // Atad Patrol base
  messenger: 'https://m.me/AtadPatrol', // facebook.com/AtadPatrol
  facebook: 'https://www.facebook.com/AtadPatrol/',
  email: 'darylestacio@ymail.com',
  goodsCap: 1500,                   // pabili: most the driver fronts before asking
  serviceRadiusKm: 9,               // GPS further than this from every town = outside area
  // Free place search + barangay lookup from OpenStreetMap (Photon + Nominatim public servers,
  // fair use). For real volume point these at a paid or self-hosted instance.
  osmPlaces: true,
  photonUrl: 'https://photon.komoot.io',
  nominatimUrl: 'https://nominatim.openstreetmap.org',
  // Optional, off: Google Maps Platform browser key (Map Tiles API, Places API (New), Geocoding API).
  // Leave empty to use OpenStreetMap + the local place list. Restrict it to this site's domain.
  googleMapsKey: '',
  tiles: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  tileAttribution: '© OpenStreetMap',
  noDriverAfterMs: 90000            // show "call the base" if nobody accepts by then
};
