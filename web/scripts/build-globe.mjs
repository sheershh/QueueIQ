// Geometry for the 3D globe on the home page (run by `make site-data`).
// Writes public/data/globe.json:
// - land: [lon, lat, ...] dots on land, on a grid of roughly equal spacing (Natural Earth 1:110m
//   land via world-atlas, public domain);
// - borders: [lon0, lat0, lon1, lat1, ...] line segments of US state borders (Census shapes,
//   public/data/states.json from scripts/site_data.py), thinned for a globe-sized view.
import { readFile, writeFile } from "node:fs/promises";
import { geoContains } from "d3-geo";
import { feature } from "topojson-client";

const SPACING = 1.0; // degrees between dots, measured along the surface
const root = new URL("..", import.meta.url);
const topo = JSON.parse(await readFile(new URL("node_modules/world-atlas/land-110m.json", root)));
const land = feature(topo, topo.objects.land);

const dots = [];
for (let lat = -58; lat <= 84; lat += SPACING) {
  const step = SPACING / Math.max(Math.cos((lat * Math.PI) / 180), 0.05);
  for (let lon = -180; lon < 180; lon += step) {
    if (geoContains(land, [lon, lat])) dots.push(+lon.toFixed(2), +lat.toFixed(2));
  }
}

const states = JSON.parse(await readFile(new URL("public/data/states.json", root)));
const segs = [];
for (const f of states.features) {
  const polys = f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : [f.geometry.coordinates];
  for (const poly of polys) {
    const ring = poly[0];
    if (ring.length < 8) continue; // tiny islands vanish at globe scale
    const kept = ring.filter((_, i) => i % 3 === 0);
    kept.push(ring[ring.length - 1]);
    for (let i = 1; i < kept.length; i++) segs.push(...kept[i - 1], ...kept[i]);
  }
}

const out = new URL("public/data/globe.json", root);
await writeFile(out, JSON.stringify({ land: dots, borders: segs.map((v) => +v.toFixed(2)) }) + "\n");
console.log(`globe.json: ${dots.length / 2} land dots, ${segs.length / 4} border segments`);
