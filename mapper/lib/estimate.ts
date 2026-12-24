import type { Point } from "./api";

/*
 * Estimates the signal between the dots, from one walk or many.
 *
 * This is a Gaussian process (the same family as kriging) on the signal to
 * spare. A message that was not heard has no value, but it is still evidence:
 * the signal there was probably below what the gateway can read. Leaving those
 * out would make coverage look better than it is, so they enter as "below 0".
 *
 * Pure and repeatable: the same dots always give the same map.
 */
export const REACH_M = 60;       // nothing is drawn further than this from a dot
export const MIN_POINTS = 10;    // fewer than this says nothing about an area
const MERGE_M = 8;               // dots this close count as one spot
const MAX_SPOTS = 300, MAX_CELLS = 6000;
const SOFT_DB = 1.5;             // the reading limit is not a sharp edge
const MEAN = 1, MEAN_SD = 5;     // before any data: around the limit, very unsure

export type Cell = { ring: [number, number][]; lat: number; lng: number; signal: number; chance: number; unsure: number };
export type Trust = "low" | "some" | "good";
export type Estimate = { cells: Cell[]; messages: number; heard: number; trust: Trust };

type Spot = { x: number; y: number; n: number; mean: number; spread: number; missed: number };
type Settings = { reach: number; swing: number; noise: number };
type Fit = Settings & { alpha: Float64Array; R: Float64Array; score: number; f: Float64Array; w: Float64Array; g: Float64Array; post: Float64Array };

const phi = (z: number) => Math.exp(-z * z / 2) / 2.5066282746310002;
// Normal probability below z (Abramowitz and Stegun 26.2.17).
export function below(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const p = phi(z) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z < 0 ? p : 1 - p;
}
// phi(z) / below(z), and log below(z), safe far out in the tail.
const ratio = (z: number) => z < -6 ? -z + 1 / -z : phi(z) / below(z);
const logBelow = (z: number) => z < -6 ? -z * z / 2 - Math.log(-z * 2.5066282746310002) : Math.log(below(z));

function covariance(d: number, s: Settings) {
  const q = Math.sqrt(3) * d / s.reach;
  return s.swing * s.swing * (1 + q) * Math.exp(-q) + MEAN_SD * MEAN_SD;
}
function cholesky(A: Float64Array, n: number) {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i * n + j];
    for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
    L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-10)) : s / L[j * n + j];
  }
  return L;
}
function solve(L: Float64Array, n: number, b: Float64Array) {
  const x = Float64Array.from(b);
  for (let i = 0; i < n; i++) { let s = x[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * x[k]; x[i] = s / L[i * n + i]; }
  for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i]; }
  return x;
}

/** Laplace approximation: finds the likeliest signal at every spot, and how sure that is. */
function fit(spots: Spot[], s: Settings, full: boolean): Fit {
  const n = spots.length, K = new Float64Array(n * n), v = s.noise ** 2, sm = Math.hypot(s.noise, SOFT_DB);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++)
    K[i * n + j] = K[j * n + i] = covariance(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y), s);
  let f = new Float64Array(n), a = new Float64Array(n);
  const g = new Float64Array(n), w = new Float64Array(n);
  const slopes = () => spots.forEach((p, i) => {
    const z = -(MEAN + f[i]) / sm, r = p.missed ? ratio(z) : 0;
    g[i] = (p.n ? p.n * (p.mean - MEAN - f[i]) / v : 0) - p.missed * r / sm;
    w[i] = p.n / v + p.missed * Math.max(r * (z + r), 1e-9) / sm ** 2;
  });
  const factor = () => {
    const B = new Float64Array(n * n);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) B[i * n + j] = Math.sqrt(w[i] * w[j]) * K[i * n + j] + (i === j ? 1 : 0);
    return cholesky(B, n);
  };
  for (let round = 0; round < 25; round++) {
    slopes();
    const L = factor(), b = new Float64Array(n), c = new Float64Array(n);
    for (let i = 0; i < n; i++) b[i] = w[i] * f[i] + g[i];
    for (let i = 0; i < n; i++) { let t = 0; for (let j = 0; j < n; j++) t += K[i * n + j] * b[j]; c[i] = Math.sqrt(w[i]) * t; }
    const y = solve(L, n, c), next = new Float64Array(n);
    a = new Float64Array(n);
    for (let i = 0; i < n; i++) a[i] = b[i] - Math.sqrt(w[i]) * y[i];
    let moved = 0;
    for (let i = 0; i < n; i++) { let t = 0; for (let j = 0; j < n; j++) t += K[i * n + j] * a[j]; next[i] = t; moved = Math.max(moved, Math.abs(t - f[i])); }
    f = next;
    if (moved < 1e-4) break;
  }
  slopes();
  const L = factor();
  // How well these settings explain the walk, with a mild prior on each.
  let score = -0.5 * ((Math.log(s.reach / 110)) / 0.7) ** 2 - 0.5 * ((s.swing - 3) / 2) ** 2 - 0.5 * ((s.noise - 3) / 1.5) ** 2;
  spots.forEach((p, i) => {
    score -= 0.5 * a[i] * f[i] + Math.log(L[i * n + i]);
    if (p.n) score -= 0.5 * (p.spread + p.n * (p.mean - MEAN - f[i]) ** 2) / v + p.n * Math.log(s.noise);
    if (p.missed) score += p.missed * logBelow(-(MEAN + f[i]) / sm);
  });
  const R = new Float64Array(full ? n * n : 0), post = new Float64Array(n);
  if (full) {
    const e = new Float64Array(n);
    for (let j = 0; j < n; j++) {
      e.fill(0); e[j] = Math.sqrt(w[j]);
      const c = solve(L, n, e);
      for (let i = 0; i < n; i++) R[i * n + j] = Math.sqrt(w[i]) * c[i];
    }
    // Variance left at each spot after seeing the data: 1/w - R/w^2.
    for (let i = 0; i < n; i++) post[i] = Math.max(1 / w[i] - R[i * n + i] / w[i] ** 2, 1e-9);
  }
  return { ...s, alpha: g.slice(), R, score, f, w: w.slice(), g: g.slice(), post };
}
const chanceOf = (mean: number, variance: number, noise: number) => below(mean / Math.sqrt(variance + noise ** 2 + SOFT_DB ** 2));

/** Groups dots into spots, so walking a loop again adds evidence, not work. */
function group(src: { x: number; y: number; v: number | null }[]) {
  for (let size = MERGE_M; ; size *= 1.4) {
    const by = new Map<string, typeof src>();
    for (const p of src) { const k = `${Math.floor(p.x / size)}:${Math.floor(p.y / size)}`, c = by.get(k); if (c) c.push(p); else by.set(k, [p]); }
    if (by.size > MAX_SPOTS) continue;
    return [...by.values()].map((c): Spot => {
      const h = c.flatMap(p => p.v == null ? [] : [p.v]), mean = h.length ? h.reduce((s, x) => s + x, 0) / h.length : 0;
      return { x: c.reduce((s, p) => s + p.x, 0) / c.length, y: c.reduce((s, p) => s + p.y, 0) / c.length, n: h.length, mean, spread: h.reduce((s, x) => s + (x - mean) ** 2, 0), missed: c.length - h.length };
    });
  }
}

/** Hides each spot in turn and asks the rest about it: does the map beat a flat average? */
function trustOf(spots: Spot[], fits: { fit: Fit; share: number }[], messages: number, heard: number): Trust {
  let map = 0, flat = 0;
  spots.forEach((p, i) => {
    const k = p.n + p.missed, others = messages - k;
    if (!others) return;
    let c = 0;
    for (const { fit: m, share } of fits) {
      const left = Math.max(1 / m.post[i] - m.w[i], 1e-6), mean = (m.f[i] / m.post[i] - (m.w[i] * m.f[i] + m.g[i])) / left;
      c += share * chanceOf(MEAN + mean, 1 / left, m.noise);
    }
    const avg = (heard - p.n) / others;
    map += p.n * (1 - c) ** 2 + p.missed * c * c; flat += p.n * (1 - avg) ** 2 + p.missed * avg * avg;
  });
  const gain = flat ? 1 - map / flat : 0;
  return messages < 40 || gain < 0.1 ? "low" : gain < 0.3 ? "some" : "good";
}

export function estimate(points: Pick<Point, "lat" | "lng" | "level" | "marginDb">[]): Estimate | null {
  const used = points.filter(p => p.level === "missed" || p.marginDb != null);
  const heard = used.filter(p => p.level !== "missed").length;
  if (used.length < MIN_POINTS || !heard) return null;
  const lat0 = used.reduce((s, p) => s + p.lat, 0) / used.length, lng0 = used.reduce((s, p) => s + p.lng, 0) / used.length;
  const mLat = 1 / 111_320, mLng = mLat / Math.max(0.05, Math.cos(lat0 * Math.PI / 180));
  const src = used.map(p => ({ x: (p.lng - lng0) / mLng, y: (p.lat - lat0) / mLat, v: p.level === "missed" ? null : p.marginDb }));
  const spots = group(src);

  // Try a range of settings and let the walk choose. Big sets choose on a sample.
  const step = Math.ceil(spots.length / 120), sample = step > 1 ? spots.filter((_, i) => i % step === 0) : spots;
  const tried = [40, 60, 90, 130, 190, 280].flatMap(reach => [1.5, 2.5, 4, 6].flatMap(swing => [1.5, 2.5, 3.5, 5].map(noise => fit(sample, { reach, swing, noise }, false)))).sort((a, b) => b.score - a.score);
  const best = tried.slice(0, spots.length > 120 ? 4 : 24), top = best[0].score;
  const total = best.reduce((s, m) => s + Math.exp(m.score - top), 0);
  const fits = best.map(m => ({ fit: fit(spots, m, true), share: Math.exp(m.score - top) / total })).filter(m => m.share > 0.005);

  // Only visit cells near dots, so two far-apart walks don't cost a huge grid.
  const near = (size: number) => {
    const cells = new Set<string>(), r = Math.ceil(REACH_M / size);
    for (const p of src) {
      const cx = Math.floor(p.x / size), cy = Math.floor(p.y / size);
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++)
        if (Math.hypot((cx + i + 0.5) * size - p.x, (cy + j + 0.5) * size - p.y) <= REACH_M) cells.add(`${cx + i}:${cy + j}`);
      if (cells.size > MAX_CELLS) return null;
    }
    return cells;
  };
  let size = 5, keys = near(size);
  while (!keys && size < REACH_M) keys = near(size *= 1.3);

  const n = spots.length, k = new Float64Array(n), cells: Cell[] = [];
  for (const key of keys ?? []) {
    const [cx, cy] = key.split(":").map(Number), x = (cx + 0.5) * size, y = (cy + 0.5) * size;
    let m1 = 0, m2 = 0, chance = 0, weight = 0;
    for (const { fit: m, share } of fits) {
      let mean = MEAN, variance = m.swing ** 2 + MEAN_SD ** 2;
      for (let i = 0; i < n; i++) { k[i] = covariance(Math.hypot(spots[i].x - x, spots[i].y - y), m); mean += k[i] * m.alpha[i]; }
      for (let i = 0; i < n; i++) { let t = 0; for (let j = 0; j < i; j++) t += m.R[i * n + j] * k[j]; variance -= k[i] * (2 * t + m.R[i * n + i] * k[i]); }
      variance = Math.max(variance, 1e-9);
      m1 += share * mean; m2 += share * (variance + mean * mean); chance += share * chanceOf(mean, variance, m.noise); weight += share;
    }
    m1 /= weight; m2 /= weight;
    const lng = (a: number) => lng0 + a * size * mLng, lat = (b: number) => lat0 + b * size * mLat;
    cells.push({ lat: lat(cy + 0.5), lng: lng(cx + 0.5), signal: m1, chance: chance / weight, unsure: Math.sqrt(Math.max(m2 - m1 * m1, 0)),
      ring: [[lng(cx), lat(cy)], [lng(cx + 1), lat(cy)], [lng(cx + 1), lat(cy + 1)], [lng(cx), lat(cy + 1)], [lng(cx), lat(cy)]] });
  }
  return { cells, messages: used.length, heard, trust: trustOf(spots, fits, used.length, heard) };
}
