// Works out where the walker stood when the gateway heard (or missed) each
// message. Pure functions: no clock, no network, so every rule is testable.

export type TrackPoint = { t: number; lat: number; lng: number; accuracy: number };
export type Reception = {
  id: string; time: string | null; rssi: number | null; snr: number | null;
  fCnt: number | null; spreadingFactor: number | null;
};
export type Level = "strong" | "good" | "weak" | "missed";
export type SurveyPoint = {
  id: string; time: string; lat: number; lng: number; accuracy: number;
  level: Level; estimated: boolean;
  rssi: number | null; snr: number | null; spreadingFactor: number | null; marginDb: number | null;
};
export type MatchResult = {
  points: SurveyPoint[];
  heard: number; missed: number;
  noLocation: number;            // events we know about but cannot place on the map
  lastHeard: { time: string; rssi: number | null; snr: number | null; level: Level } | null;
};

const MAX_GAP_MS = 15_000;       // both neighbours must be this close to interpolate
const MAX_SINGLE_MS = 5_000;     // with only one neighbour, it must be closer
const MAX_ACCURACY_M = 50;
const MAX_MISSES = 5_000;

// Lowest SNR a LoRa receiver can still decode, by spreading factor.
const SNR_LIMIT: Record<number, number> = { 7: -7.5, 8: -10, 9: -12.5, 10: -15, 11: -17.5, 12: -20 };

export function snrMargin(snr: number | null, sf: number | null): number | null {
  if (snr == null) return null;
  return Math.round((snr - (SNR_LIMIT[sf ?? 10] ?? -15)) * 10) / 10;
}
export function levelOf(margin: number | null): Level {
  if (margin == null) return "weak";
  return margin > 10 ? "strong" : margin >= 5 ? "good" : "weak";
}

// A phone often starts from a rough guess, then snaps to the real place. When
// the position jumps faster than anyone travels, even allowing for the stated
// accuracy, everything before the jump is that guess. Only the start is judged:
// later on there is no telling which side of a jump is wrong.
const SETTLE_MS = 120_000, MAX_SPEED_MS = 30;
export function settled(track: TrackPoint[]): TrackPoint[] {
  let from = 0;
  for (let i = 1; i < track.length && track[i].t - track[0].t <= SETTLE_MS; i++) {
    const a = track[i - 1], b = track[i];
    const y = (b.lat - a.lat) * 111_320, x = (b.lng - a.lng) * 111_320 * Math.cos(a.lat * Math.PI / 180);
    if (Math.hypot(x, y) - a.accuracy - b.accuracy > MAX_SPEED_MS * Math.max(1, (b.t - a.t) / 1000)) from = i;
  }
  return track.slice(from);
}

export function locate(track: TrackPoint[], t: number): { lat: number; lng: number; accuracy: number } | null {
  // track is sorted by time; find the first point at or after t
  let lo = 0, hi = track.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (track[m].t < t) lo = m + 1; else hi = m; }
  const after = track[lo], before = track[lo - 1];
  const ok = (p?: TrackPoint) => p && p.accuracy <= MAX_ACCURACY_M ? p : undefined;
  if (after && after.t === t) return ok(after) ? { lat: after.lat, lng: after.lng, accuracy: after.accuracy } : null;
  if (before && after && t - before.t <= MAX_GAP_MS && after.t - t <= MAX_GAP_MS) {
    if (!ok(before) || !ok(after)) return null;
    const f = (t - before.t) / (after.t - before.t);
    return {
      lat: before.lat + (after.lat - before.lat) * f,
      lng: before.lng + (after.lng - before.lng) * f,
      accuracy: Math.max(before.accuracy, after.accuracy),
    };
  }
  const near = [before, after].find(p => p && Math.abs(p.t - t) <= MAX_SINGLE_MS);
  return ok(near) ? { lat: near!.lat, lng: near!.lng, accuracy: near!.accuracy } : null;
}

export function matchSurvey(input: {
  track: TrackPoint[]; receptions: Reception[];
  startedAt: number; endedAt: number; intervalSeconds: number; finished: boolean;
}): MatchResult {
  const { startedAt, endedAt, finished } = input;
  const step = input.intervalSeconds * 1000;
  const track = settled([...input.track].sort((a, b) => a.t - b.t));

  const seen = new Set<string>();
  const heard = input.receptions
    .map(r => ({ ...r, t: r.time ? Date.parse(r.time) : NaN }))
    .filter(r => Number.isFinite(r.t) && r.t >= startedAt - 2_000 && r.t <= endedAt + 2_000)
    .sort((a, b) => a.t - b.t)
    // A confirmed message the board repeats keeps its counter: count it once.
    .filter((r, i, all) => { const dup = i > 0 && r.fCnt != null && r.fCnt === all[i - 1].fCnt; return !dup && !seen.has(r.id) && seen.add(r.id); });

  const result: MatchResult = { points: [], heard: heard.length, missed: 0, noLocation: 0, lastHeard: null };
  // Nothing heard at all may just mean the board is off. Do not paint the
  // whole walk as "no signal"; the app shows a warning instead.
  if (!heard.length) return result;

  const place = (id: string, t: number, rest: Omit<SurveyPoint, "id" | "time" | "lat" | "lng" | "accuracy">) => {
    const at = locate(track, t);
    if (!at) { result.noLocation++; return; }
    result.points.push({ id, time: new Date(t).toISOString(), ...at, ...rest });
  };
  const miss = (t: number) => {
    if (result.missed >= MAX_MISSES) return;
    result.missed++;
    place(`m${Math.round(t)}`, t, { level: "missed", estimated: true, rssi: null, snr: null, spreadingFactor: null, marginDb: null });
  };
  const spread = (from: number, to: number, n: number) => { for (let i = 1; i <= n; i++) miss(from + (to - from) * i / (n + 1)); };

  // Before the first heard message: its counter says how many came before it.
  const first = heard[0];
  const lead = Math.min(Math.floor((first.t - startedAt) / step), first.fCnt ?? 0);
  for (let i = lead; i >= 1; i--) miss(first.t - i * step);

  heard.forEach((r, i) => {
    const prev = heard[i - 1];
    // The counter going down means the board rejoined, so the gap is unknown.
    if (prev && prev.fCnt != null && r.fCnt != null && r.fCnt > prev.fCnt + 1) {
      const room = Math.max(1, Math.ceil((r.t - prev.t) / step * 1.5));
      spread(prev.t, r.t, Math.min(r.fCnt - prev.fCnt - 1, room));
    }
    const marginDb = snrMargin(r.snr, r.spreadingFactor);
    const level = levelOf(marginDb);
    place(r.id, r.t, { level, estimated: false, rssi: r.rssi, snr: r.snr, spreadingFactor: r.spreadingFactor, marginDb });
    result.lastHeard = { time: new Date(r.t).toISOString(), rssi: r.rssi, snr: r.snr, level };
  });

  // After the last heard message. During a live walk, wait for two missed
  // sends plus a little delivery time before calling anything lost.
  const last = heard[heard.length - 1].t;
  const silent = endedAt - last;
  if (finished || silent > step * 2 + 10_000) {
    const n = Math.floor((silent - step * 0.25) / step);
    for (let i = 1; i <= n; i++) miss(last + i * step);
  }
  return result;
}
