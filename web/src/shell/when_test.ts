// The next lesson in a panel row: «ср 18:00» within the coming days, the date
// further on, so a weekday never stands for two dates.
import { DAY, HOUR, ms } from "../domain/fixture_test.ts";
import { assertEquals } from "../testing/assert.ts";
import { formatDay, formatNext } from "./when.ts";

// Wednesday 2026-12-16, 10:00 UTC.
const NOW = Date.UTC(2026, 11, 16, 10, 0);

function show(at: number): string {
  return formatNext(ms(at), ms(NOW), "ru", "UTC");
}

Deno.test("formatNext: weekday and time within the coming six days", () => {
  assertEquals(show(NOW + 8 * HOUR), "ср 18:00");
  assertEquals(show(NOW + DAY), "чт 10:00");
  assertEquals(show(NOW + 6 * DAY - 1), "вт 09:59");
});

Deno.test("formatNext: the date from six days on", () => {
  assertEquals(show(NOW + 6 * DAY), "22.12, 10:00");
  assertEquals(show(NOW + 7 * DAY + 8 * HOUR), "23.12, 18:00");
});

Deno.test("formatDay: the date in words, with the weekday when asked", () => {
  assertEquals(formatDay("2026-12-15", "ru", false), "15 декабря");
  assertEquals(formatDay("2026-12-17", "ru", true), "чт, 17 декабря");
  assertEquals(formatDay("2027-01-01", "ru", true), "пт, 1 января");
});
