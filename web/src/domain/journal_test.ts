// The journal's own helpers: the largest moment of the envelope's `at`.
import { assertEquals } from "../testing/assert.ts";
import { HOUR, journal, MINUTE, T0 } from "./fixture_test.ts";
import { lastAt } from "./journal.ts";

Deno.test("lastAt of an empty journal is null", () => {
  assertEquals(lastAt([]), null);
});

Deno.test("lastAt is the largest moment, not the last written one", () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 });
  j.client(2, "Лев", { at: T0 + 3 * HOUR });
  j.client(3, "Каа", { at: T0 + MINUTE });
  assertEquals(lastAt(j.events), (T0 + 3 * HOUR) * 1024);
});
