// Time: milliseconds of the UTC epoch as a brand.
import { assertEquals } from "../testing/assert.ts";
import { time } from "./time.brand.ts";

Deno.test("time accepts a safe integer of milliseconds", () => {
  assertEquals(time(Date.UTC(2026, 11, 11, 9, 0)), { ok: true, value: 1_796_979_600_000 });
  assertEquals(time(0).ok, true);
  assertEquals(time(-1).ok, true);
});

Deno.test("time takes the moments a Date can hold and no others", () => {
  // ±100 million days from the epoch: past them Date and Intl throw.
  const edge = 8_640_000_000_000_000;
  for (const ms of [edge, -edge]) {
    assertEquals(time(ms), { ok: true, value: ms }, String(ms));
    assertEquals(Number.isNaN(new Date(ms).getTime()), false, String(ms));
  }
  for (const ms of [edge + 1, -edge - 1]) {
    assertEquals(time(ms), { ok: false, error: { kind: "range" } }, String(ms));
    assertEquals(Number.isNaN(new Date(ms).getTime()), true, String(ms));
  }
});

Deno.test("time rejects what is not a safe integer", () => {
  for (const ms of [0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
    assertEquals(time(ms), { ok: false, error: { kind: "range" } }, String(ms));
  }
});
