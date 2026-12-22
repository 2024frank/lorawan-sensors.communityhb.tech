import test from "node:test";
import assert from "node:assert/strict";
import { toEui } from "./eui.ts";
import { below, estimate, REACH_M, type Estimate } from "./estimate.ts";
import { metresBetween } from "./utils.ts";
test("MAC and DevEUI both work", () => {
  assert.equal(toEui("7C:0C:5F:8E:AC:38"), "7c0c5ffffe8eac38");
  assert.equal(toEui("7c0c5ffffe8eac38"), "7c0c5ffffe8eac38");
  assert.equal(toEui("7c0c5f"), null); assert.equal(toEui("zz0c5f8eac38"), null);
});

const heard = (x: number, y: number, marginDb: number) => ({ lat: 41.29 + y / 111_320, lng: -82.22 + x / 83_600, level: "good" as const, marginDb });
const missed = (x: number, y: number) => ({ ...heard(x, y, 0), level: "missed" as const, marginDb: null });
const at = (e: Estimate, x: number, y: number) => e.cells.reduce((a, b) => Math.hypot(b.lat - 41.29 - y / 111_320, (b.lng + 82.22 - x / 83_600) * .75) < Math.hypot(a.lat - 41.29 - y / 111_320, (a.lng + 82.22 - x / 83_600) * .75) ? b : a);
// Strong in the west, lost in the east.
const split = [...Array.from({ length: 25 }, (_, i) => heard((i % 5) * 25, Math.floor(i / 5) * 25, 8 + i % 3)), ...Array.from({ length: 25 }, (_, i) => missed(300 + (i % 5) * 25, Math.floor(i / 5) * 25))];
test("the normal curve is right", () => { for (const [z, p] of [[0, .5], [1.96, .975], [-1.6449, .05]]) assert.ok(Math.abs(below(z) - p) < 1e-4); });
test("heard areas come out strong and missed areas weak", () => {
  const e = estimate(split)!, west = at(e, 50, 50), east = at(e, 350, 50);
  assert.ok(west.signal > 6 && west.chance > .85, JSON.stringify(west)); assert.ok(east.signal < -1 && east.chance < .3, JSON.stringify(east));
  assert.equal(e.trust, "good"); assert.equal(e.heard, 25);
});
test("nothing is drawn far from a dot, and the edge is less sure than the middle", () => {
  const e = estimate(split)!;
  for (const c of e.cells) assert.ok(Math.min(...split.map(p => metresBetween(c, p))) <= REACH_M + 1);
  assert.ok(at(e, -45, 50).unsure > at(e, 50, 50).unsure);
});
test("walking the same loop again makes it surer", () => {
  assert.ok(at(estimate([...split, ...split, ...split])!, 50, 50).unsure < at(estimate(split)!, 50, 50).unsure);
});
test("noise with no pattern is reported as low trust", () => {
  const mixed = Array.from({ length: 60 }, (_, i) => (i * 7919 % 13) % 2 ? heard((i % 8) * 40, Math.floor(i / 8) * 40, 2) : missed((i % 8) * 40, Math.floor(i / 8) * 40));
  assert.equal(estimate(mixed)!.trust, "low");
});
test("too little data gives no estimate", () => {
  assert.equal(estimate([]), null); assert.equal(estimate(split.slice(0, 5)), null); assert.equal(estimate(split.slice(25)), null);
});
test("a very large set still finishes, within the cell limit", () => {
  const many = Array.from({ length: 2000 }, (_, i) => i % 3 ? heard((i * 37) % 3000, (i * 91) % 3000, 4) : missed((i * 37) % 3000, (i * 91) % 3000));
  const e = estimate(many)!; assert.ok(e.cells.length > 0 && e.cells.length <= 6000 && e.cells.every(c => Number.isFinite(c.signal) && Number.isFinite(c.unsure)));
});
