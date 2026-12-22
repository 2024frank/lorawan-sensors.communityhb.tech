import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Hono } from "hono";
import { registerSurveys, endOf } from "./surveys.js";
import { sha256, type AppUser } from "./store.js";

// A tiny in-memory stand-in for services/datastore/surveys.py.
const db = new Map<string, any>();
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url!, "http://x"), org = u.searchParams.get("org");
  let raw = ""; for await (const ch of req) raw += ch;
  const body = raw ? JSON.parse(raw) : {}, [, , id, sub] = u.pathname.split("/");
  const send = (s: number, d: unknown) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(d)); };
  if (!id && req.method === "POST") { db.set(body.id, { survey: { ...body, stoppedAt: null }, track: [], receptions: [] }); return send(201, db.get(body.id).survey); }
  if (!id) return send(200, [...db.values()].map(x => x.survey).filter(s => s.orgId === org));
  const s = db.get(id);
  if (!s || s.survey.orgId !== org) return send(404, { error: "not found" });
  if (sub === "track") { for (const p of body.points) if (!s.track.some((x: any) => x.t === p.t)) s.track.push(p); return send(200, { ok: true }); }
  if (req.method === "PATCH") { Object.assign(s.survey, body.name ? { name: body.name } : {}, body.stoppedAt ? { stoppedAt: s.survey.stoppedAt ?? body.stoppedAt } : {}); return send(200, s.survey); }
  if (req.method === "DELETE") { db.delete(id); return send(200, { ok: true }); }
  return send(200, s);
});

const DEV = "7c0c5ffffe8eac38", GW = "24e124fffefe2354";
const user = (id: string, role: AppUser["role"], orgId: string): AppUser =>
  ({ id, email: `${id}@example.com`, name: `Name ${id}`, role, orgId, mustChangePassword: false, source: "app", createdAt: "" });
const users = [user("walker", "manager", "A"), user("other", "manager", "A"), user("boss", "admin", "A"), user("look", "viewer", "A"), user("far", "admin", "B")];
const app = new Hono();
let call: (who: string | null, method: string, path: string, body?: unknown) => Promise<{ status: number; data: any }>;

before(async () => {
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const find = (c: any) => users.find(u => u.id === c.req.header("x-user")) ?? null;
  // The same two rules server.ts applies before these routes.
  app.use("*", async (c, next) => {
    const u = find(c);
    if (!u) return c.json({ error: "unauthorized" }, 401);
    if (u.role === "viewer" && c.req.method !== "GET") return c.json({ error: "read-only" }, 403);
    return next();
  });
  let n = 0;
  registerSurveys(app, {
    baseUrl: `http://127.0.0.1:${(server.address() as any).port}`, user: find,
    org: async u => ({ tenantId: u.orgId!, appId: `app-${u.orgId}` }),
    ownsDevice: async (eui, org) => eui === DEV && org.tenantId === "A",
    gateways: async org => org.tenantId === "A" ? [{ eui: GW, name: "AJLC roof", location: { lat: 41.29, lng: -82.22 } }] : [],
    users: () => users, newId: () => `walk${++n}`, hash: sha256,
  });
  call = async (who, method, path, body) => {
    const res = await app.request(path, { method, headers: { ...(who ? { "x-user": who } : {}), "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    return { status: res.status, data: text.startsWith("{") ? JSON.parse(text) : text };
  };
});
after(() => server.close());

const good = { devEui: DEV, gatewayId: GW, name: "  North   Quad ", intervalSeconds: 20 };
const start = async (who = "walker") => (await call(who, "POST", "/surveys", good)).data.survey;
const pt = (t: number, o = {}) => ({ t, lat: 41.29, lng: -82.22, accuracy: 6, ...o });

test("signed out is refused, viewers can look but not record", async () => {
  assert.equal((await call(null, "GET", "/surveys")).status, 401);
  assert.equal((await call("look", "GET", "/surveys")).status, 200);
  assert.equal((await call("look", "POST", "/surveys", good)).status, 403);
});
test("start checks its input and who owns the board and gateway", async () => {
  assert.equal((await start()).name, "North Quad");
  for (const [change, status] of [[{ name: " " }, 400], [{ devEui: "x" }, 400], [{ intervalSeconds: 1 }, 400], [{ devEui: "0".repeat(16) }, 404], [{ gatewayId: "0".repeat(16) }, 404]] as const)
    assert.equal((await call("walker", "POST", "/surveys", { ...good, ...change })).status, status);
  assert.equal((await call("far", "POST", "/surveys", good)).status, 404);
});
test("another organization cannot see or change a walk", async () => {
  const { id } = await start();
  assert.equal((await call("far", "GET", `/surveys/${id}`)).status, 404);
  assert.equal((await call("far", "DELETE", `/surveys/${id}`)).status, 404);
  assert.equal((await call("far", "GET", `/surveys/${id}/csv`)).status, 404);
  assert.ok(!(await call("far", "GET", "/surveys")).data.items.length);
});
test("only the walker adds positions, and bad ones are dropped", async () => {
  const { id } = await start(), now = Date.now();
  assert.equal((await call("other", "POST", `/surveys/${id}/track`, { points: [pt(now)] })).status, 403);
  const r = await call("walker", "POST", `/surveys/${id}/track`, { points: [pt(now), pt(now + 1, { lat: 95 }), pt(now - 9e6), pt(now + 9e6), { t: "x" }, null] });
  assert.deepEqual([r.status, r.data.saved, r.data.rejected], [200, 1, 5]);
  await call("walker", "POST", `/surveys/${id}/track`, { points: [pt(now)] });
  assert.equal(db.get(id).track.length, 1);
  assert.equal((await call("walker", "POST", `/surveys/${id}/track`, { points: [] })).status, 400);
});
test("the path and the walker's name are limited", async () => {
  const { id } = await start();
  assert.ok(Array.isArray((await call("walker", "GET", `/surveys/${id}`)).data.track));
  const seen = (await call("other", "GET", `/surveys/${id}`)).data;
  assert.equal(seen.track, null); assert.ok(!("creatorName" in seen.survey)); assert.ok(!("createdBy" in seen.survey));
  assert.equal((await call("boss", "GET", `/surveys/${id}`)).data.survey.creatorName, "Name walker");
  assert.ok(!JSON.stringify([...db.values()]).includes("@"));
});
test("only the walker or an admin can stop, rename or delete", async () => {
  const { id } = await start();
  assert.equal((await call("other", "POST", `/surveys/${id}/stop`)).status, 403);
  assert.equal((await call("other", "DELETE", `/surveys/${id}`)).status, 403);
  const a = (await call("walker", "POST", `/surveys/${id}/stop`)).data.survey.stoppedAt;
  assert.equal((await call("boss", "POST", `/surveys/${id}/stop`)).data.survey.stoppedAt, a);
  assert.equal((await call("boss", "PATCH", `/surveys/${id}`, { name: "Quad" })).data.survey.name, "Quad");
  assert.equal((await call("walker", "DELETE", `/surveys/${id}`)).status, 200);
  assert.equal((await call("walker", "GET", `/surveys/${id}`)).status, 404);
});
test("positions sent after Stop still reach the shared map", async () => {
  const { id } = await start(), t = Date.now();
  db.get(id).receptions.push({ id: "1", time: new Date(t).toISOString(), rssi: -99, snr: -9, fCnt: 0, spreadingFactor: 10 });
  await call("walker", "POST", `/surveys/${id}/stop`);
  const dots = async () => (await call("look", "GET", "/surveys/map")).data.items.find((x: any) => x.id === id).points.length;
  assert.equal(await dots(), 0);
  await call("walker", "POST", `/surveys/${id}/track`, { points: [pt(t)] });
  assert.equal(await dots(), 1);
  assert.match((await call("look", "GET", `/surveys/${id}/csv`)).data, /41\.290000,-82\.220000,6,good,false,-99,-9,10/);
});
test("a walk nobody stopped ends at its last position", () => {
  const s: any = { startedAt: new Date(0).toISOString(), stoppedAt: null };
  assert.deepEqual(endOf(s, [pt(60_000)], 9e6), { endedAt: 60_000, finished: true });
  assert.equal(endOf(s, [pt(60_000)], 90_000).finished, false);
});
