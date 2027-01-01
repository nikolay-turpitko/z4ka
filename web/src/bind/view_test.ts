import { assertEquals } from "../testing/assert.ts";
import { asAttr, asFlag, asKey, asList, asText, lookup } from "./view.ts";

const view = {
  title: "Панель",
  count: 3,
  isDebtor: true,
  none: null,
  client: { alias: "Маша", card: { left: 2 } },
  items: [{ id: "a" }],
};

Deno.test("lookup: follows names through plain objects", () => {
  assertEquals(lookup(view, ["title"]), { ok: true, value: { present: true, value: "Панель" } });
  assertEquals(lookup(view, ["client", "card", "left"]), {
    ok: true,
    value: { present: true, value: 2 },
  });
  assertEquals(lookup(view, ["none"]), { ok: true, value: { present: true, value: null } });
  assertEquals(lookup(Object.assign(Object.create(null), { x: 1 }), ["x"]), {
    ok: true,
    value: { present: true, value: 1 },
  });
});

Deno.test("lookup: a missing last name is absence, not an error", () => {
  assertEquals(lookup(view, ["nope"]), { ok: true, value: { present: false } });
  assertEquals(lookup(view, ["client", "nope"]), { ok: true, value: { present: false } });
});

Deno.test("lookup: a broken way to the last name is an error", () => {
  for (const path of [
    ["nope", "x"],
    ["title", "length"],
    ["none", "x"],
    ["count", "x"],
    ["items", "length"],
    ["items", "0"],
  ]) {
    assertEquals(lookup(view, path).ok, false, path.join("."));
  }
  assertEquals(lookup([1], ["length"]).ok, false, "array as the view");
  assertEquals(lookup(new Map([["x", 1]]), ["x"]).ok, false, "Map is not a plain object");
});

Deno.test("lookup: only own fields, never the prototype", () => {
  for (const name of ["toString", "constructor", "__proto__", "hasOwnProperty"]) {
    assertEquals(lookup(view, [name]), { ok: true, value: { present: false } }, name);
  }
  const inherited = Object.create({ secret: "x" });
  assertEquals(lookup(inherited, ["secret"]).ok, false, "a non-plain object");
});

Deno.test("asText: strings as they are, finite numbers through String", () => {
  assertEquals(asText("Маша"), { ok: true, value: "Маша" });
  assertEquals(asText(""), { ok: true, value: "" });
  assertEquals(asText(2.5), { ok: true, value: "2.5" });
  assertEquals(asText(0), { ok: true, value: "0" });
  for (const bad of [true, false, null, undefined, {}, [], Number.NaN, Infinity, 1n]) {
    assertEquals(asText(bad).ok, false, String(bad));
  }
});

Deno.test("asFlag: booleans only, no truthiness", () => {
  assertEquals(asFlag(true), { ok: true, value: true });
  assertEquals(asFlag(false), { ok: true, value: false });
  for (const bad of [0, 1, "", "true", null, undefined, {}, []]) {
    assertEquals(asFlag(bad).ok, false, String(bad));
  }
});

Deno.test("asAttr: string sets, true sets empty, false/null/absence remove", () => {
  const present = (value: unknown) => asAttr({ present: true, value });
  assertEquals(present("x"), { ok: true, value: "x" });
  assertEquals(present(""), { ok: true, value: "" });
  assertEquals(present(7), { ok: true, value: "7" });
  assertEquals(present(true), { ok: true, value: "" });
  assertEquals(present(false), { ok: true, value: null });
  assertEquals(present(null), { ok: true, value: null });
  assertEquals(asAttr({ present: false }), { ok: true, value: null });
  for (const bad of [undefined, {}, [], Number.NaN]) {
    assertEquals(present(bad).ok, false, String(bad));
  }
});

Deno.test("asKey: a list key is a string or a finite number", () => {
  assertEquals(asKey("a"), { ok: true, value: "a" });
  assertEquals(asKey(12), { ok: true, value: "12" });
  for (const bad of [null, undefined, true, {}, Number.NaN]) {
    assertEquals(asKey(bad).ok, false, String(bad));
  }
});

Deno.test("asList: arrays only", () => {
  assertEquals(asList([1, 2]), { ok: true, value: [1, 2] });
  assertEquals(asList([]), { ok: true, value: [] });
  for (const bad of [null, undefined, {}, "ab", { length: 1, 0: "a" }]) {
    assertEquals(asList(bad).ok, false, String(bad));
  }
});
