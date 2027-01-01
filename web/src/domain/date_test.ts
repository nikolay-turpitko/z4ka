// A calendar date as a brand: the canonical form of a day that exists.
import { assertEquals } from "../testing/assert.ts";
import { calendarDate } from "./date.brand.ts";

const FORMAT_ERROR = { ok: false, error: { kind: "format" } };
const DAY_ERROR = { ok: false, error: { kind: "day" } };

Deno.test("calendarDate: the last day of every month, and not the day after", () => {
  const last = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  last.forEach((days, i) => {
    const month = `2026-${String(i + 1).padStart(2, "0")}`;
    assertEquals(calendarDate(`${month}-01`), { ok: true, value: `${month}-01` });
    assertEquals(calendarDate(`${month}-${days}`), { ok: true, value: `${month}-${days}` });
    assertEquals(calendarDate(`${month}-${days + 1}`), DAY_ERROR, `${month}-${days + 1}`);
  });
});

Deno.test("calendarDate: 29 February only in a leap year", () => {
  for (const year of ["2024", "2000", "2400", "0004"]) {
    assertEquals(calendarDate(`${year}-02-29`).ok, true, year);
    assertEquals(calendarDate(`${year}-02-30`), DAY_ERROR, year);
  }
  for (const year of ["2025", "2026", "1900", "2100"]) {
    assertEquals(calendarDate(`${year}-02-29`), DAY_ERROR, year);
  }
});

Deno.test("calendarDate: no month 0 or 13, no day 0, no year 0", () => {
  for (const raw of ["2026-00-10", "2026-13-10", "2026-12-00", "0000-01-01"]) {
    assertEquals(calendarDate(raw), DAY_ERROR, raw);
  }
  assertEquals(calendarDate("0001-01-01").ok, true);
  assertEquals(calendarDate("9999-12-31").ok, true);
});

Deno.test("calendarDate: another spelling is refused, not repaired", () => {
  for (const raw of [
    "",
    "2026-12-1",
    "2026-1-01",
    "26-12-01",
    "12026-12-01",
    "+2026-12-01",
    "2026/12/01",
    "01.12.2026",
    " 2026-12-01",
    "2026-12-01 ",
    "2026-12-01\n",
    "2026-12-01T00:00",
    "20261201",
    "٢٠٢٦-١٢-٠١",
  ]) {
    assertEquals(calendarDate(raw), FORMAT_ERROR, JSON.stringify(raw));
  }
});
