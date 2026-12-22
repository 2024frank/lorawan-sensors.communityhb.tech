import test from "node:test";
import assert from "node:assert/strict";
import { toEui } from "./eui.ts";
test("MAC and DevEUI both work", () => {
  assert.equal(toEui("7C:0C:5F:8E:AC:38"), "7c0c5ffffe8eac38");
  assert.equal(toEui("7c0c5ffffe8eac38"), "7c0c5ffffe8eac38");
  assert.equal(toEui("7c0c5f"), null); assert.equal(toEui("zz0c5f8eac38"), null);
});
