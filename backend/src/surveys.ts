// Signal surveys: someone carries a board and a phone, the phone sends its
// position, and we match it by time to what the gateway heard.
import type { Hono } from "hono";
import { matchSurvey, settled, type MatchResult, type Reception, type TrackPoint } from "./survey-match.js";
import type { AppUser } from "./store.js";

type Org = { tenantId: string; appId: string };
type Survey = {
  id: string; orgId: string; devEui: string; gatewayId: string; name: string;
  createdBy: string; intervalSeconds: number; startedAt: string; stoppedAt: string | null;
};
type Stored = { survey: Survey; track: TrackPoint[]; receptions: Reception[] };
type Deps = {
  baseUrl: string;
  user: (c: any) => AppUser | null;
  org: (u: AppUser) => Promise<Org>;
  ownsDevice: (eui: string, org: Org) => Promise<boolean>;
  gateways: (org: Org) => Promise<{ eui: string; name: string; location: { lat: number; lng: number } | null }[]>;
  users: () => AppUser[];
  newId: () => string;
  hash: (s: string) => string;
};

const EUI = /^[0-9a-f]{16}$/;
const MAX_BATCH = 500;
// A walk nobody stopped (phone died) ends at its last position after this long.
const ABANDONED_MS = 30 * 60_000;

export function endOf(s: Survey, track: TrackPoint[], now: number): { endedAt: number; finished: boolean } {
  if (s.stoppedAt) return { endedAt: Date.parse(s.stoppedAt), finished: true };
  const last = track.length ? track[track.length - 1].t : Date.parse(s.startedAt);
  return now - last > ABANDONED_MS ? { endedAt: last, finished: true } : { endedAt: now, finished: false };
}

export function registerSurveys(app: Hono, d: Deps) {
  const url = (path: string, org: Org) => `${d.baseUrl}${path}?org=${encodeURIComponent(org.tenantId)}`;
  // Some accounts have an email address as their id. Store a hash instead.
  const creatorKey = (u: AppUser) => d.hash(`survey:${u.id}`).slice(0, 24);

  async function call<T>(method: string, path: string, org: Org, body?: unknown): Promise<{ status: number; data: T }> {
    const res = await fetch(url(path, org), {
      method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status >= 500) throw new Error(`survey datastore returned ${res.status}`);
    return { status: res.status, data: await res.json() as T };
  }
  const run = (s: Stored, now: number): MatchResult & { finished: boolean } => {
    const { endedAt, finished } = endOf(s.survey, s.track, now);
    return { finished, ...matchSurvey({ track: s.track, receptions: s.receptions, startedAt: Date.parse(s.survey.startedAt), endedAt, intervalSeconds: s.survey.intervalSeconds, finished }) };
  };
  const canManage = (u: AppUser, s: Survey) => u.role === "admin" || s.createdBy === creatorKey(u);
  function shown(u: AppUser, s: Survey) {
    const { createdBy, orgId: _org, ...rest } = s;
    const creator = u.role === "admin" ? d.users().find(x => creatorKey(x) === createdBy)?.name ?? null : undefined;
    return { ...rest, mine: createdBy === creatorKey(u), canManage: canManage(u, s), ...(creator !== undefined ? { creatorName: creator } : {}) };
  }
  // Finished walks do not change, apart from late uploads, which clear this.
  const cache = new Map<string, MatchResult & { finished: boolean }>();

  // One place for sign-in, organization and datastore errors.
  const route = (fn: (c: any, u: AppUser, org: Org) => Promise<Response>) => async (c: any) => {
    const u = d.user(c)!;
    try { return await fn(c, u, await d.org(u)); }
    catch (e) { console.error("surveys:", e); return c.json({ error: "Surveys are temporarily unavailable" }, 503); }
  };
  const load = async (c: any, org: Org) => {
    const id = String(c.req.param("id"));
    if (!/^[\w-]{1,64}$/.test(id)) return null;
    const r = await call<Stored>("GET", `/surveys/${id}`, org);
    return r.status === 200 ? r.data : null;
  };
  const missing = (c: any) => c.json({ error: "walk not found" }, 404);
  const readJson = async (c: any): Promise<any> => { try { return await c.req.json() ?? {}; } catch { return {}; } };
  const cleanName = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

  app.get("/surveys", route(async (c, u, org) => {
    const r = await call<Survey[]>("GET", "/surveys", org);
    return c.json({ items: r.data.map(s => shown(u, s)) });
  }));

  // Every dot of every walk, for the shared map. No tracks and no names.
  app.get("/surveys/map", route(async (c, _u, org) => {
    const gateway = c.req.query("gateway")?.toLowerCase(), device = c.req.query("device")?.toLowerCase();
    const from = Date.parse(c.req.query("from") ?? ""), to = Date.parse(c.req.query("to") ?? "");
    const all = (await call<Survey[]>("GET", "/surveys", org)).data.filter(s =>
      (!gateway || s.gatewayId === gateway) && (!device || s.devEui === device) &&
      !(Date.parse(s.startedAt) < from) && !(Date.parse(s.startedAt) > to));
    const items = [];
    for (const s of all) {
      let m = cache.get(s.id);
      if (!m) {
        const r = await call<Stored>("GET", `/surveys/${s.id}`, org);
        if (r.status !== 200) continue;
        m = run(r.data, Date.now());
        if (m.finished) cache.set(s.id, m);
      }
      items.push({ id: s.id, name: s.name, devEui: s.devEui, gatewayId: s.gatewayId, startedAt: s.startedAt, points: m.points });
    }
    return c.json({ items, gateways: (await d.gateways(org)).filter(g => g.location) });
  }));

  app.post("/surveys", route(async (c, u, org) => {
    const b = await readJson(c);
    const devEui = String(b.devEui ?? "").trim().toLowerCase(), gatewayId = String(b.gatewayId ?? "").trim().toLowerCase();
    const name = cleanName(b.name), intervalSeconds = Number(b.intervalSeconds ?? 30);
    if (!name) return c.json({ error: "Give the walk a name" }, 400);
    if (!EUI.test(devEui) || !EUI.test(gatewayId)) return c.json({ error: "Choose a board and a gateway" }, 400);
    if (!Number.isInteger(intervalSeconds) || intervalSeconds < 10 || intervalSeconds > 3600)
      return c.json({ error: "The send interval must be 10 to 3600 seconds" }, 400);
    if (!await d.ownsDevice(devEui, org)) return c.json({ error: "sensor not found" }, 404);
    if (!(await d.gateways(org)).some(g => g.eui === gatewayId)) return c.json({ error: "gateway not found" }, 404);
    const r = await call<Survey>("POST", "/surveys", org, {
      id: d.newId(), orgId: org.tenantId, devEui, gatewayId, name, createdBy: creatorKey(u), intervalSeconds, startedAt: new Date().toISOString(),
    });
    if (r.status !== 201) throw new Error("survey was not saved");
    return c.json({ survey: shown(u, r.data), serverTime: Date.now() }, 201);
  }));

  app.get("/surveys/:id", route(async (c, u, org) => {
    const s = await load(c, org);
    if (!s) return missing(c);
    const manage = canManage(u, s.survey);
    return c.json({
      survey: shown(u, s.survey), ...run(s, Date.now()),
      gateway: (await d.gateways(org)).find(g => g.eui === s.survey.gatewayId) ?? null,
      // The path someone took is more personal than the dots.
      track: manage ? settled(s.track).map(p => [p.lng, p.lat]) : null,
      serverTime: Date.now(),
    });
  }));

  app.post("/surveys/:id/track", route(async (c, u, org) => {
    const s = await load(c, org);
    if (!s) return missing(c);
    if (s.survey.createdBy !== creatorKey(u)) return c.json({ error: "Only the person who started this walk can add to it" }, 403);
    const raw = (await readJson(c)).points;
    if (!Array.isArray(raw) || !raw.length || raw.length > MAX_BATCH) return c.json({ error: `Send 1 to ${MAX_BATCH} points` }, 400);
    const min = Date.parse(s.survey.startedAt) - 60_000;
    const max = (s.survey.stoppedAt ? Date.parse(s.survey.stoppedAt) : Date.now()) + 60_000;
    const num = (v: unknown) => typeof v === "number" && Number.isFinite(v);
    const points = raw.filter((p: any) => p && num(p.t) && num(p.lat) && num(p.lng) && num(p.accuracy) &&
      Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && p.accuracy >= 0 && p.t >= min && p.t <= max)
      .map((p: any) => ({ t: Math.round(p.t), lat: p.lat, lng: p.lng, accuracy: p.accuracy }));
    if (points.length) {
      const r = await call<{ error?: string }>("POST", `/surveys/${s.survey.id}/track`, org, { points });
      if (r.status !== 200) return c.json({ error: r.data.error ?? "The points were not saved" }, r.status as 400);
      cache.delete(s.survey.id);
    }
    return c.json({ saved: points.length, rejected: raw.length - points.length, serverTime: Date.now() });
  }));

  app.post("/surveys/:id/stop", route(async (c, u, org) => {
    const s = await load(c, org);
    if (!s) return missing(c);
    if (!canManage(u, s.survey)) return c.json({ error: "You can't stop this walk" }, 403);
    const r = await call<Survey>("PATCH", `/surveys/${s.survey.id}`, org, { stoppedAt: new Date().toISOString() });
    cache.delete(s.survey.id);
    return c.json({ survey: shown(u, r.data) });
  }));

  app.patch("/surveys/:id", route(async (c, u, org) => {
    const s = await load(c, org);
    if (!s) return missing(c);
    if (!canManage(u, s.survey)) return c.json({ error: "You can't rename this walk" }, 403);
    const name = cleanName((await readJson(c)).name);
    if (!name) return c.json({ error: "Give the walk a name" }, 400);
    return c.json({ survey: shown(u, (await call<Survey>("PATCH", `/surveys/${s.survey.id}`, org, { name })).data) });
  }));

  app.delete("/surveys/:id", route(async (c, u, org) => {
    const s = await load(c, org);
    if (!s) return missing(c);
    if (!canManage(u, s.survey)) return c.json({ error: "You can't delete this walk" }, 403);
    await call("DELETE", `/surveys/${s.survey.id}`, org);
    cache.delete(s.survey.id);
    return c.json({ ok: true });
  }));

  app.get("/surveys/:id/csv", route(async (c, _u, org) => {
    const s = await load(c, org);
    if (!s) return missing(c);
    const rows = run(s, Date.now()).points.map(p =>
      [p.time, p.lat.toFixed(6), p.lng.toFixed(6), Math.round(p.accuracy), p.level, p.estimated, p.rssi ?? "", p.snr ?? "", p.spreadingFactor ?? ""].join(","));
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="walk-${s.survey.id}.csv"`);
    return c.body(["time,latitude,longitude,accuracy_m,signal,estimated,rssi_dbm,snr_db,spreading_factor", ...rows].join("\n") + "\n");
  }));
}
