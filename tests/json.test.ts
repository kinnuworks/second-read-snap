// Reading the model's JSON answer when it adds text or a second block after it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { firstJsonObject } from "../src/lib/json.ts";

test("trailing text after the object", () => {
  assert.deepEqual(firstJsonObject('{"a": 1}\n\nNote: {b} was not stated.'), { a: 1 });
});
test("text before, braces inside strings", () => {
  assert.deepEqual(firstJsonObject('Here: {"s": "x } y", "n": {"m": [1, 2]}} done'), { s: "x } y", n: { m: [1, 2] } });
});
test("two objects: the first wins", () => {
  assert.deepEqual(firstJsonObject('{"a": 1} {"b": 2}'), { a: 1 });
});
test("no object throws", () => {
  assert.throws(() => firstJsonObject("no json here"));
});
