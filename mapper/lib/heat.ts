import type { Point } from "./api";
import { metresBetween } from "./utils";
// Fills in the area around measured spots with a distance-weighted average of
// the signal to spare. Nothing is drawn further than REACH_M from a real dot:
// beyond that we have no evidence either way.
const REACH_M = 45, MAX_CELLS = 6000, MISSED_DB = -4;
export function heat(points: Point[]): GeoJSON.FeatureCollection {
  const src = points.flatMap(p => p.level === "missed" ? [{ ...p, v: MISSED_DB }] : p.marginDb == null ? [] : [{ ...p, v: p.marginDb }]);
  const out: GeoJSON.Feature[] = [];
  if (!src.length) return { type: "FeatureCollection", features: out };
  const lat0 = src.reduce((s, p) => s + p.lat, 0) / src.length;
  const mLat = 1 / 111_320, mLng = mLat / Math.max(0.05, Math.cos(lat0 * Math.PI / 180));
  // Only visit cells near dots, so two far-apart walks don't cost a huge grid.
  const near = (size: number) => {
    const cells = new Map<string, typeof src>(), n = Math.ceil(REACH_M / size);
    for (const p of src) {
      const x = Math.floor(p.lng / (mLng * size)), y = Math.floor(p.lat / (mLat * size));
      for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) { const k = `${x + i}:${y + j}`, c = cells.get(k); if (c) c.push(p); else cells.set(k, [p]); }
      if (cells.size > MAX_CELLS) return null;
    }
    return cells;
  };
  let size = 4, cells = near(size);
  while (!cells && size < 45) cells = near(size *= 1.4);
  for (const [k, ps] of cells ?? []) {
    const [x, y] = k.split(":").map(Number), w = mLng * size, h = mLat * size, c = { lat: (y + .5) * h, lng: (x + .5) * w };
    let sum = 0, weight = 0;
    for (const p of ps) { const d = metresBetween(c, p); if (d > REACH_M) continue; const q = 1 / Math.max(d, 4) ** 2; sum += p.v * q; weight += q; }
    if (!weight) continue;
    out.push({ type: "Feature", properties: { v: Math.round(sum / weight * 10) / 10 }, geometry: { type: "Polygon", coordinates: [[[x * w, y * h], [(x + 1) * w, y * h], [(x + 1) * w, (y + 1) * h], [x * w, (y + 1) * h], [x * w, y * h]]] } });
  }
  return { type: "FeatureCollection", features: out };
}
