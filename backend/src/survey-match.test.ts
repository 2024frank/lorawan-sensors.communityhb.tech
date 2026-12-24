import test from "node:test";
import assert from "node:assert/strict";
import { locate, matchSurvey, settled, levelOf, snrMargin, type Reception, type TrackPoint } from "./survey-match.js";

const T0 = Date.parse("2026-12-21T15:00:00Z");
const at = (s: number) => T0 + s * 1000;
const p = (s: number, lat: number, accuracy = 8): TrackPoint => ({ t: at(s), lat, lng: -82.2, accuracy });
const rx = (s: number, fCnt: number, snr = -5, id = `r${s}`): Reception =>
  ({ id, time: new Date(at(s)).toISOString(), rssi: -100, snr, fCnt, spreadingFactor: 10 });
const walk = (n: number) => Array.from({ length: n / 5 + 1 }, (_, i) => p(i * 5, 41 + i * 0.0001));
const run = (track: TrackPoint[], receptions: Reception[], end: number, finished = true) =>
  matchSurvey({ track, receptions, startedAt: T0, endedAt: at(end), intervalSeconds: 20, finished });

test("exact time uses that point", () => assert.equal(locate([p(0, 41), p(10, 42)], at(10))!.lat, 42));
test("between two points it interpolates", () => {
  const r = locate([p(0, 41, 5), p(10, 42, 9)], at(5))!;
  assert.equal(r.lat, 41.5); assert.equal(r.accuracy, 9);
});
test("a gap over 15 s has no location", () => assert.equal(locate([p(0, 41), p(40, 42)], at(20)), null));
test("one neighbour must be within 5 s", () => {
  assert.equal(locate([p(0, 41)], at(4))!.lat, 41);
  assert.equal(locate([p(0, 41)], at(6)), null);
});
test("poor accuracy has no location", () => assert.equal(locate([p(0, 41, 8), p(10, 42, 80)], at(5)), null));
test("empty track has no location", () => assert.equal(locate([], at(5)), null));

test("a rough first position is dropped once the phone snaps to the real one", () => {
  const guess = [p(0, 41, 14), p(2, 41, 17)], real = [p(5, 41.00114, 6), p(7, 41.00115, 6)]; // 127 m in 3 s
  assert.deepEqual(settled([...guess, ...real]), real);
  // A message sent long before the snap has no known place.
  const r = run([p(0, 41, 14), p(10, 41, 17), p(13, 41.00114, 6), p(15, 41.00115, 6)], [rx(2, 0), rx(14, 1)], 15);
  assert.equal(r.points.length, 1); assert.equal(r.noLocation, 1);
});
test("walking, driving and later jumps keep the whole track", () => {
  assert.equal(settled(walk(60)).length, 13);
  const car = Array.from({ length: 10 }, (_, i) => p(i * 5, 41 + i * 0.001)); // 22 m/s
  assert.equal(settled(car).length, 10);
  const late = [p(0, 41), p(200, 41), p(203, 41.01)];
  assert.equal(settled(late).length, 3);
  assert.deepEqual(settled([]), []);
});

test("levels follow the SNR margin", () => {
  assert.equal(snrMargin(-12, 10), 3); assert.equal(snrMargin(-7, 7), 0.5);
  assert.deepEqual([12, 10, 5, 3, -1].map(levelOf), ["strong", "good", "good", "weak", "weak"]);
});

test("all heard: no misses", () => {
  const r = run(walk(60), [rx(5, 0), rx(25, 1), rx(45, 2)], 60);
  assert.equal(r.heard, 3); assert.equal(r.missed, 0); assert.equal(r.points.length, 3);
});
test("a counter gap becomes evenly spaced misses", () => {
  const r = run(walk(80), [rx(5, 10), rx(65, 13)], 70);
  const m = r.points.filter(x => x.level === "missed" && Date.parse(x.time) > at(5));
  assert.deepEqual(m.map(x => (Date.parse(x.time) - T0) / 1000), [25, 45]);
  assert.ok(m.every(x => x.estimated && x.rssi === null));
});
test("a huge counter jump cannot flood the map", () => {
  const r = run(walk(60), [rx(5, 0), rx(45, 5000)], 50);
  assert.ok(r.missed <= 3);
});
test("a rejoin resets the counter without misses", () => {
  const r = run(walk(60), [rx(5, 50), rx(25, 0), rx(45, 1)], 60);
  assert.equal(r.points.filter(x => x.level === "missed" && Date.parse(x.time) > at(5)).length, 0);
});
test("a repeated message counts once", () => assert.equal(run(walk(30), [rx(5, 4), rx(6, 4, -5, "again")], 20).heard, 1));
test("nothing heard paints nothing", () => {
  const r = run(walk(300), [], 300);
  assert.equal(r.points.length, 0); assert.equal(r.missed, 0); assert.equal(r.lastHeard, null);
});
test("silence at the end is missed only once it is certain", () => {
  assert.equal(run(walk(60), [rx(5, 0)], 45, false).missed, 0);
  assert.equal(run(walk(60), [rx(5, 0)], 60, false).missed, 2);
  assert.equal(run(walk(60), [rx(5, 0)], 60, true).missed, 2);
});
test("misses before the first heard message are limited by its counter", () => {
  assert.equal(run(walk(80), [rx(65, 0)], 70).missed, 0);
  assert.equal(run(walk(80), [rx(65, 2)], 70).missed, 2);
});
test("messages without a position are counted, not drawn", () => {
  const r = run([p(0, 41), p(5, 41)], [rx(5, 0), rx(25, 1)], 30);
  assert.equal(r.points.length, 1); assert.equal(r.noLocation, 1);
});
test("messages outside the walk are ignored", () => assert.equal(run(walk(60), [rx(-60, 0), rx(5, 3), rx(500, 9)], 30).heard, 1));
test("nanosecond timestamps from ChirpStack parse", () => {
  const r = run(walk(30), [{ ...rx(5, 0), time: "2026-12-21T15:00:05.548745248+00:00" }], 20);
  assert.equal(r.heard, 1);
});
