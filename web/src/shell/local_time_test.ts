// Local date and time ↔ moment, in zones with and without daylight saving:
// an hour the clocks skip names no moment, an hour they repeat names two.
import { DAY, HOUR, MINUTE, ms } from "../domain/fixture_test.ts";
import { assert, assertEquals } from "../testing/assert.ts";
import { localDate, localParts, momentsOf } from "./local_time.ts";

function parts(iso: string, zone: string): string {
  const p = localParts(ms(Date.parse(iso)), zone);
  return `${p.date} ${p.time}`;
}

// The moments as ISO text without the seconds: «2026-12-15T07:00».
function moments(date: string, time: string, zone: string): readonly string[] {
  return momentsOf({ date, time }, zone).map((t) => new Date(t).toISOString().slice(0, 16));
}

Deno.test("localParts: the date and the time of the zone, as the fields take them", () => {
  assertEquals(parts("2026-12-15T07:05:59Z", "UTC"), "2026-12-15 07:05");
  assertEquals(parts("2026-12-15T21:30:00Z", "Europe/Moscow"), "2026-12-16 00:30");
  assertEquals(parts("2026-01-01T02:00:00Z", "America/New_York"), "2025-12-31 21:00");
  assertEquals(parts("2026-12-15T07:00:00Z", "Asia/Kolkata"), "2026-12-15 12:30");
});

Deno.test("localParts: midnight is 00:00 of the new day", () => {
  assertEquals(parts("2026-12-15T21:00:00Z", "Europe/Moscow"), "2026-12-16 00:00");
});

Deno.test("localDate: the calendar date of the zone", () => {
  const at = ms(Date.UTC(2026, 11, 15, 21, 30));
  assertEquals(localDate(at, "UTC"), "2026-12-15");
  assertEquals(localDate(at, "Europe/Moscow"), "2026-12-16");
  assertEquals(localDate(ms(Date.UTC(2026, 0, 1, 2, 0)), "America/New_York"), "2025-12-31");
});

Deno.test("momentsOf: an ordinary time is one moment", () => {
  assertEquals(moments("2026-12-15", "10:00", "Europe/Moscow"), ["2026-12-15T07:00"]);
  assertEquals(moments("2026-12-16", "00:30", "Asia/Almaty"), ["2026-12-15T19:30"]);
  assertEquals(moments("2025-12-31", "21:00", "America/New_York"), ["2026-01-01T02:00"]);
  assertEquals(moments("2026-07-01", "10:00", "Europe/Berlin"), ["2026-07-01T08:00"]);
  assertEquals(moments("2026-12-01", "10:00", "Europe/Berlin"), ["2026-12-01T09:00"]);
});

Deno.test("momentsOf: a skipped hour has no moment, its edges have one", () => {
  // Berlin, 2026-03-29: 02:00 → 03:00.
  assertEquals(moments("2026-03-29", "01:59", "Europe/Berlin"), ["2026-03-29T00:59"]);
  assertEquals(moments("2026-03-29", "02:00", "Europe/Berlin"), []);
  assertEquals(moments("2026-03-29", "02:59", "Europe/Berlin"), []);
  assertEquals(moments("2026-03-29", "03:00", "Europe/Berlin"), ["2026-03-29T01:00"]);
  // New York, 2026-03-08: 02:00 → 03:00.
  assertEquals(moments("2026-03-08", "02:30", "America/New_York"), []);
  // Lord Howe, 2026-10-04: 02:00 → 02:30, half an hour only.
  assertEquals(moments("2026-10-04", "02:15", "Australia/Lord_Howe"), []);
  assertEquals(moments("2026-10-04", "02:30", "Australia/Lord_Howe"), ["2026-10-03T15:30"]);
  // Cairo, 2026-04-24: the day starts at 01:00.
  assertEquals(moments("2026-04-24", "00:30", "Africa/Cairo"), []);
  // Apia had no 2011-12-30 at all.
  assertEquals(moments("2011-12-30", "12:00", "Pacific/Apia"), []);
});

Deno.test("momentsOf: a repeated hour has two moments, the earlier first", () => {
  // Berlin, 2026-10-25: 03:00 → 02:00.
  assertEquals(moments("2026-10-25", "01:59", "Europe/Berlin"), ["2026-10-24T23:59"]);
  assertEquals(moments("2026-10-25", "02:00", "Europe/Berlin"), [
    "2026-10-25T00:00",
    "2026-10-25T01:00",
  ]);
  assertEquals(moments("2026-10-25", "02:59", "Europe/Berlin"), [
    "2026-10-25T00:59",
    "2026-10-25T01:59",
  ]);
  assertEquals(moments("2026-10-25", "03:00", "Europe/Berlin"), ["2026-10-25T02:00"]);
  // New York, 2026-11-01: 02:00 → 01:00.
  assertEquals(moments("2026-11-01", "01:30", "America/New_York"), [
    "2026-11-01T05:30",
    "2026-11-01T06:30",
  ]);
  // Lord Howe, 2026-04-05: 02:00 → 01:30, half an hour only.
  assertEquals(moments("2026-04-05", "01:45", "Australia/Lord_Howe"), [
    "2026-04-04T14:45",
    "2026-04-04T15:15",
  ]);
});

Deno.test("momentsOf: what is no date or no time names no moment", () => {
  assertEquals(moments("", "10:00", "UTC"), []);
  assertEquals(moments("2026-12-15", "", "UTC"), []);
  assertEquals(moments("2026-02-30", "10:00", "UTC"), []);
  assertEquals(moments("2026-13-01", "10:00", "UTC"), []);
  assertEquals(moments("2026-12-15", "24:00", "UTC"), []);
  assertEquals(moments("15.12.2026", "10:00", "UTC"), []);
});

Deno.test("momentsOf: gives back what localParts shows, around a change of the clocks", () => {
  for (const [zone, day] of [
    ["Europe/Berlin", "2026-03-29"],
    ["Europe/Berlin", "2026-10-25"],
    ["Australia/Lord_Howe", "2026-04-05"],
    ["Asia/Tbilisi", "2026-03-29"],
  ] as const) {
    const start = Date.parse(`${day}T00:00Z`) - DAY;
    for (let t = start; t < start + 3 * DAY; t += HOUR / 2) {
      const found = momentsOf(localParts(ms(t), zone), zone);
      assert(found.includes(ms(t)), `${zone}: ${new Date(t).toISOString()} is lost`);
    }
  }
  // Not only whole half hours.
  const odd = ms(Date.UTC(2026, 11, 15, 7, 7));
  assertEquals(momentsOf(localParts(odd, "UTC"), "UTC"), [odd]);
  assertEquals(momentsOf(localParts(ms(odd + MINUTE / 2), "UTC"), "UTC"), [odd]);
});
