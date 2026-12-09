# Atad Patrol customer web app

The page the Facebook Page links to. A customer picks **Pabili** (buy for me) or **Padala** (send), chooses where from and which barangay it goes to, sees the rate-card price, and places the order. Then they follow the driver on the map. Dispatch and the driver side are not here; they plug in through `js/adapter.js` (Takeaway Pacific later).

Run it: serve the folder over HTTPS (any static host). For a local look: `python3 -m http.server` in this folder, then open `http://localhost:8000/`.
Demo switches: `?demo=fast` (or `#fast`) runs the order states quickly, `?demo=nodriver` (or `#nodriver`) shows the "no driver free" path. The hash form works where the query string is dropped, such as the claude.ai preview link. The demo OTP is `1234`. In demo mode, when the browser refuses GPS (the preview always does), "Dito sa akin" uses the sample spot `demoGps` in `config.js` and says so.

## What is better than the demo

| | Demo (`atad-flow.html`) | This app |
|---|---|---|
| Map | Drawn SVG, fake streets | Real map (Leaflet + OpenStreetMap) tinted to the Atad palette, with a drawn map in the demo's style underneath that shows whenever tiles can't load |
| Drop-off | Pick from a list | "Dito sa akin" (GPS, straight to the price) or "Ibang lugar": search a barangay, town or place, or move the map under the pin. The pin label shows the barangay and price live ("San Nicolas · ₱60"). Typed text with no match is kept as the address and the customer places the pin. The barangay list appears only if the pin can't be matched |
| Motion | Pins, route draw | Pins drop with squash and a name card, curved route draws A→B, radar while matching, top-down rider that turns with the road, leaves a trail and carries an ETA bubble, camera follows unless the customer pans (then a recenter button) |
| Price screen | Long scroll | One screen on 320–414 px phones; optional extras (landmark, receiver, extra stores) are chips that open on tap |
| Price | Rate card, two numbers off | Exactly the 10 Mar 2026 card (Talang ₱190, Talipapa ₱70), plus groceries/palengke ₱35 and extra-store fees as receipt lines. Full rate card viewable in-app |
| Pabili | One text line | A shopping list (type an item and press Enter or Add, type "bigas, itlog" for several, or tap a common-item chip; each starts at quantity 1, optional note per item behind "+ Note", −/+ to change, tap the name to edit, the bin at 1 removes it) **or** a photo of the written list (shrunk on the phone to ~150 KB before sending), goods cap shown up front |
| GPS fails / denied | Not handled | Clear message, barangay list stays open, "drop a pin" by dragging the map |
| Place not in the list | Dead end | Type anything, then pin it (pickup and drop-off) |
| No driver | Not handled | After 90 s (or when the backend says so): call the base, text the order, or keep waiting |
| No signal | Not handled | Offline banner. If sending fails, one tap opens SMS to the base with the whole order already written |
| Closed by accident | Order lost | The active order is kept on the phone and reopens on the tracking screen |
| Trust | Driver card | Rate-card source on the ticket, driver name, plate, handover code, call/text driver, call base visible on every screen, "do not pay GCash in advance" |
| Weight | 98 KB single file + Google Fonts | ~75 KB gzipped code, no web fonts, works offline after first visit (service worker) |
| Security | `innerHTML` free already | Same rule kept, plus a strict CSP (scripts only from this site), no third-party requests except map tiles |

## Simple mode (for any reader, grade 5 and up)

One question per screen with numbered dots: where from, what to buy (pabili only, text or a photo), where to ("Yes, to me here" with GPS, or "No, somewhere else" on the map), then "Tama ba?": the order read back as one sentence, one big price and one button. Cash is preselected, the phone is asked once, and optional extras sit behind "May iba pa?".

Every screen: one question, at most one box and two buttons, no subtitles. Call, Messenger, email, rates, cancel and start-over live in the top-bar "?" menu. Tap any bold part of the "Tama ba?" sentence to change it.

## Design

Built around the logo: lettering cyan `#0AA2E0` for the brand, active states and route; scooter red `#E0141F` for the one main button per screen and the pickup pin; helmet navy `#2B3FA0` for the drop-off pin and driver. Red is also used for errors, which is the one overlap with DESIGN-RULES.md (we went with the logo look as asked). Contrast: white text only sits on red, navy and ink; cyan carries dark text.

Look: flat and plain, like a standard food or delivery app. Solid brand colours, white cards with thin borders, one soft shadow only on things that float over the map (top buttons, the sheet, pins). No gradients, raised edges, tilted icons or glows.

Finishing details: borders are see-through ink so they work on any colour, nested corners follow outer radius minus padding, gradients blend in OKLCH, icon strokes match the bold text, long sheets fade at the bottom while there is more, status icons swap with a short blur, and the camera fits the route into the visible map between the top bar and the sheet. No dark mode: the app is used outdoors in sunlight.

Motion: logo splash (first open per session, tap to skip), sheets rise and stagger, pins drop, the route draws itself A→B, the price counts up, a radar pulse while finding a driver, and the scooter rides the route. Everything turns off under "reduce motion".

Fonts: system font instead of Inter, which saves ~100 KB on prepaid data.

## Files

```
index.html             page shell, CSP, icon sprite
css/app.css            all styling
js/config.js           base phone, Messenger link, goods cap, tile host, Google key slot
js/osm.js              OpenStreetMap place search (Photon) and barangay lookup (Nominatim)
js/google.js           optional Google map tiles, Places search, reverse geocode (only with a key)
js/data.js             rate card, towns, pickup landmarks
js/i18n.js             every string, Taglish + English
js/adapter.js          backend seam + demo backend
js/app.js              the app
sw.js                  offline cache (bump VERSION on each deploy)
manifest.webmanifest   add-to-home-screen
vendor/leaflet/        Leaflet 1.9.4, served locally (BSD-2)
img/                   logo and icons made from the supplied logo
```

## Plugging in the backend

Set `window.ATAD_BACKEND` before `adapter.js` and set `demo: false` in `config.js`. It needs `createOrder`, `watchOrder`, `cancelOrder`, `sendOtp`, `verifyOtp`, and should add `reverseGeocode(lat, lon)` returning the rate-card barangay at a point (signatures at the top of `adapter.js`). Without it the app falls back to the placeholder points in `data.js`. Meter (per-km) fares stay internal and are never shown to customers. The order object it receives is built in `buildOrder()` in `app.js`; the `total` is an estimate and the server must re-price from its own rate table. The status names match Takeaway Pacific's (`REQUESTED … DELIVERED`, plus `NO_DRIVER`).

## Map and place search: OpenStreetMap (free, default)

The map is OpenStreetMap. Typing in either search box also asks **Photon** (OpenStreetMap search, built for search-as-you-type) for shops, streets and places in Pampanga, under our own landmark list. The barangay at the pin comes from **Nominatim** (OpenStreetMap's address lookup) and is matched to the rate card by name; if OpenStreetMap has no barangay name there, the customer picks it from the town's list. If either service is slow (5 s) or down, the app falls back to the local list and placeholder points.

Fair use: the public Photon and Nominatim servers are free but rate-limited (Nominatim: 1 request a second; the app throttles and caches). OpenStreetMap's tile server has the same kind of policy. That is fine for a launch; for real volume, set `photonUrl`, `nominatimUrl` and `tiles` in `config.js` to a paid OSM host (e.g. MapTiler, Geoapify, Stadia, LocationIQ) or a self-hosted one, and add the new hosts to the CSP in `index.html`. OpenStreetMap's barangay coverage in these towns is untested (the services are blocked in this sandbox; tests used simulated answers), so check a few addresses on a phone.

## Optional: Google map and places (off; needs a key)

Set `googleMapsKey` in `js/config.js` and the app switches to a Google map (styled to the Atad colours), Google Places results under the local list in both searches, and the barangay read from Google at the pin (matched to the rate card by name; asked if no match). Without a key, or with no signal, it falls back to OpenStreetMap, the drawn map, the local list and the placeholder points.

To get the key (Google Cloud Console, needs billing):
1. Create a project, enable **Map Tiles API**, **Places API (New)** and **Geocoding API**.
2. Create an API key. Restrict it to **HTTP referrers** = the site's domain, and to **those three APIs** only. A browser key is visible to visitors; the restrictions are its protection.
3. Put it in `googleMapsKey` at deploy time. Set a budget alert in Billing.

Before launch with Google: show the official Google logo on the map (currently the attribution text from the Map Tiles viewport call is shown), and confirm the barangay names Google returns for Sta. Ana, Candaba, San Luis, Arayat and Mexico match the card spellings (tested only with simulated Google responses here).

## Needs checking before launch

Guessed or placeholder, flagged in the code too:

1. **Base phone number, Page link and email** are set in `config.js` (+63 950 582 5677, facebook.com/AtadPatrol). Check that `m.me/AtadPatrol` opens the Page's Messenger.
2. **Coordinates are approximate.** Town centres and landmarks are from memory. Barangay points in `data.js` are **placeholders** spread around each town centre (cheaper ones nearer), so the demo pin names a barangay. The real barangay must come from `reverseGeocode` with boundary data. The price always comes from the card.
3. **Pickup landmark list** is a starter set (public markets, SM City Pampanga, SM Downtown). I dropped "SM San Luis" and "Puregold Sta. Ana" from the demo because I could not confirm them.
4. **Extra-store fee outside Sta. Ana and SM/San Fernando.** The card only gives ₱15 (Sta. Ana) and ₱35 (SM/San Fdo). Candaba, San Luis, Arayat and Mexico pickups use ₱35 for now.
5. **"Pasabuy" (₱125, San Fernando)** is described to customers as "shared run, takes longer". Confirm that is what it means.
6. **Barangay spellings** follow the card ("Dalan Laun", "Talipapa"). Some may be sitios rather than official barangays; that is fine for pricing.
7. **Map tiles.** OpenStreetMap's free tile server is fine for a small launch but has a fair-use policy. For real volume, switch `tiles` in `config.js` to a paid provider (or Takeaway Pacific's) and update the CSP `img-src` in `index.html` and the host in `sw.js`.
8. **Tagalog copy** is a first pass. A native speaker should read `js/i18n.js`.
9. **Hosting headers**: add `Content-Security-Policy` with `frame-ancestors 'none'`, `Strict-Transport-Security`, and `X-Content-Type-Options: nosniff` at the host. A meta CSP cannot set `frame-ancestors`.
10. **OTP** is simulated. The real one must be server-side with rate limits per number and per IP.

## Tested

Headless Chromium, phone emulation at 320, 360 and 414 px wide: full Pabili order (pickup, GPS, barangay search, validation errors, a 3000×4000 list photo shrunk to 960×1280, GCash, OTP, tracking to delivered), Padala with a typed place and pin drop, San Fernando fixed/pasabuy in English, offline submit, rate card, no-driver path with map tiles blocked, and reload during a live order. No horizontal scroll, no console errors, no CSP violations.
Tile colour tint is untested on real tiles (blocked in the sandbox). Barangay auto-detect from the pin needs barangay boundary data; for now the pin finds the town and the customer taps the barangay.
Not tested: a real phone, Messenger's in-app browser itself, real GPS, the service worker (needs HTTPS), real tiles in this sandbox (tile hosts are blocked here, so tests used a stand-in tile).
