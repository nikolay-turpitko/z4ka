import { assertEquals } from "../testing/assert.ts";
import { parseAction, parseName, parsePath } from "./name.ts";

Deno.test("parsePath: names joined by dots", () => {
  assertEquals(parsePath("alias"), { ok: true, value: ["alias"] });
  assertEquals(parsePath("client.alias"), { ok: true, value: ["client", "alias"] });
  assertEquals(parsePath("a_1.B2._c"), { ok: true, value: ["a_1", "B2", "_c"] });
});

Deno.test("parsePath: anything but a name is an error", () => {
  for (const bad of [
    "",
    " ",
    " alias",
    "alias ",
    ".alias",
    "alias.",
    "a..b",
    "1a",
    "a.1",
    "items[0]",
    "a-b",
    "$a",
    "debt > 0",
    "!isDebtor",
    "fmt(x)",
    "a=b",
    "a.b.",
    "ал",
  ]) {
    assertEquals(parsePath(bad).ok, false, `"${bad}" parsed as a path`);
  }
});

Deno.test("parsePath: the error names the text", () => {
  const r = parsePath("debt > 0");
  assertEquals(r.ok ? "" : r.error.includes('"debt > 0"'), true);
});

Deno.test("parseName: one name, no dots", () => {
  assertEquals(parseName("markPaid"), { ok: true, value: "markPaid" });
  for (const bad of ["", "a.b", "mark paid", "go()", "1go"]) {
    assertEquals(parseName(bad).ok, false, `"${bad}" parsed as a name`);
  }
});

Deno.test("parseAction: click by default, event:name otherwise", () => {
  assertEquals(parseAction("markPaid"), { ok: true, value: { event: "click", name: "markPaid" } });
  assertEquals(parseAction("change:setFilter"), {
    ok: true,
    value: { event: "change", name: "setFilter" },
  });
  assertEquals(parseAction("focusin:show"), {
    ok: true,
    value: { event: "focusin", name: "show" },
  });
});

Deno.test("parseAction: a broken event or name is an error", () => {
  for (const bad of [
    "",
    ":go",
    "change:",
    "Change:go",
    "on-click:go",
    "change:set.filter",
    "a:b:c",
    "change :go",
  ]) {
    assertEquals(parseAction(bad).ok, false, `"${bad}" parsed as an action`);
  }
});
