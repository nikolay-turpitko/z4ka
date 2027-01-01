import { assert, assertEquals, assertThrows } from "./assert.ts";

Deno.test("assertEquals: equal plain data passes", () => {
  assertEquals({ a: [1, 2n, "x"], b: { c: null } }, { b: { c: null }, a: [1, 2n, "x"] });
});

Deno.test("assertEquals: differences fail", () => {
  assertThrows(() => assertEquals(1, 2));
  assertThrows(() => assertEquals([1], [1, 2]));
  assertThrows(() => assertEquals({ a: 1 }, { a: 1, b: 1 }));
  assertThrows(() => assertEquals({ a: undefined }, {}));
  assertThrows(() => assertEquals([1], { 0: 1 }));
  assertThrows(() => assertEquals(1n, 1));
});

Deno.test("assertEquals: non-plain objects are refused, not compared", () => {
  assertThrows(() => assertEquals(new Map(), new Map()));
});

Deno.test("assert and assertThrows", () => {
  assert(true);
  assertThrows(() => assert(false));
  assertThrows(() => assertThrows(() => undefined));
});
