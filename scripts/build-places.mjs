/* Builds data/places.json, the dots on the globe, from the Radio Browser directory.
   Run: node scripts/build-places.mjs [output-file]   (Node 18+, downloads about 30 MB)
   Output: { built, radius, places: [[lat, lng, count, countryCode, region]], countries: [[code, lat, lng, count]] }
   The dots only say where stations are; the app asks the directory for the stations themselves. */
import { writeFile, rename } from "node:fs/promises";

const OUT = process.argv[2] || new URL("../data/places.json", import.meta.url).pathname;
const SERVERS = ["de1", "fi1", "de2", "nl1"].map(s => `https://${s}.api.radio-browser.info`);
const RADIUS_KM = 10; // stations this close to a dot belong to it

/* Capitals of the Arab countries. Most Arab stations have no coordinates, so each
   country also gets one marker that opens its full list. */
const CAPITALS = {
  EG: [30.04, 31.24], SA: [24.71, 46.68], AE: [24.45, 54.38], KW: [29.38, 47.99], QA: [25.29, 51.53],
  BH: [26.23, 50.59], OM: [23.59, 58.41], JO: [31.95, 35.93], LB: [33.89, 35.50], SY: [33.51, 36.29],
  IQ: [33.31, 44.36], PS: [31.90, 35.20], YE: [15.37, 44.19], LY: [32.89, 13.19], TN: [36.81, 10.18],
  DZ: [36.75, 3.06], MA: [34.02, -6.84], SD: [15.50, 32.56], MR: [18.08, -15.98], SO: [2.05, 45.32],
  DJ: [11.59, 43.15], KM: [-11.70, 43.26]
};

async function get(path) {
  let last;
  for (const server of SERVERS) {
    try {
      const r = await fetch(server + path, { headers: { "User-Agent": "radio-globe-builder/1.0" }, signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { last = e; console.error(server, String(e.message || e)); }
  }
  throw last;
}

const rad = Math.PI / 180;
function km(a, b) {
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
            Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}
function top(values) {
  const n = {};
  values.filter(Boolean).forEach(v => { n[v] = (n[v] || 0) + 1; });
  return Object.keys(n).sort((a, b) => n[b] - n[a])[0] || "";
}

const [rows, countryRows] = await Promise.all([
  get("/json/stations/search?has_geo_info=true&hidebroken=true&limit=100000"),
  get("/json/countries?hidebroken=true")
]);

/* 1. Group stations that share the same spot (about 1 km). */
const spots = new Map();
for (const s of rows) {
  const lat = s.geo_lat, lng = s.geo_long;
  if (typeof lat !== "number" || typeof lng !== "number" || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
  if (Math.abs(lat) < 0.01 && Math.abs(lng) < 0.01) continue; // 0,0 means "unknown"
  const key = lat.toFixed(2) + "," + lng.toFixed(2);
  if (!spots.has(key)) spots.set(key, { lat: +lat.toFixed(2), lng: +lng.toFixed(2), stations: [] });
  spots.get(key).stations.push(s);
}

/* 2. Busiest spots become dots and absorb their neighbours. */
const buckets = new Map(); // 1-degree latitude bands, to avoid comparing everything with everything
const places = [];
for (const spot of [...spots.values()].sort((a, b) => b.stations.length - a.stations.length)) {
  const band = Math.floor(spot.lat);
  let home = null, best = RADIUS_KM;
  for (const b of [band - 1, band, band + 1]) for (const p of buckets.get(b) || []) {
    const d = km(p, spot);
    if (d < best) { best = d; home = p; }
  }
  if (home) { home.stations.push(...spot.stations); continue; }
  places.push(spot);
  if (!buckets.has(band)) buckets.set(band, []);
  buckets.get(band).push(spot);
}

const total = places.reduce((n, p) => n + p.stations.length, 0);
if (total < 10000) throw new Error(`Only ${total} stations with coordinates: keeping the old file.`);

const counts = {};
countryRows.forEach(r => { counts[r.iso_3166_1] = (counts[r.iso_3166_1] || 0) + r.stationcount; });

const out = {
  built: new Date().toISOString().slice(0, 10),
  radius: RADIUS_KM * 1000,
  places: places.map(p => [p.lat, p.lng, p.stations.length, top(p.stations.map(s => s.countrycode)),
                           top(p.stations.map(s => (s.state || "").trim())).slice(0, 40)]),
  countries: Object.keys(CAPITALS).filter(c => counts[c]).map(c => [c, ...CAPITALS[c], counts[c]])
};
await writeFile(OUT + ".tmp", JSON.stringify(out));
await rename(OUT + ".tmp", OUT);
console.log(`${total} stations in ${places.length} places, ${out.countries.length} countries -> ${OUT}`);
