// The first move of the page on its base: an empty
// start opens its own screen over the panel, a journal with data never shows
// it, and a page already where it belongs stays.
import { assertEquals } from "../testing/assert.ts";
import { settingsView, startMove } from "./settings.ts";

Deno.test("startMove: an empty journal opens the start over any screen", () => {
  assertEquals(startMove("panel", true), "open-start");
  assertEquals(startMove("schedule", true), "open-start");
});

Deno.test("startMove: an empty journal already on the start stays", () => {
  assertEquals(startMove("start", true), null);
});

Deno.test("startMove: data on the start goes to the panel", () => {
  assertEquals(startMove("start", false), "to-panel");
});

Deno.test("startMove: data on any other screen stays there", () => {
  assertEquals(startMove("panel", false), null);
  assertEquals(startMove("schedule", false), null);
});

Deno.test("settingsView: the app's own storage shows its own line, no other", () => {
  const v = settingsView("app", "test");
  assertEquals(
    [v.isInApp, v.isPersisted, v.isNotPersisted, v.isPersistUnknown],
    [true, false, false, false],
  );
});
