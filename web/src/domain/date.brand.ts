// A calendar date, "2026-12-16": a day on the wall calendar with no time and
// no zone, a brand on string. As text it sorts by date. The clock is never
// read here: the shell turns a moment into a date of its zone.
import { err, ok, type Result } from "./result.ts";

export type CalendarDate = string & { readonly __brand: "CalendarDate" };

export type DateError = { readonly kind: "format" } | { readonly kind: "day" };

const FORMAT = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysIn(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

// Only the canonical form of a day that exists: no spaces, no short fields,
// no 30 February. The year 0000 is refused, as <input type="date"> does.
export function calendarDate(raw: string): Result<CalendarDate, DateError> {
  const match = FORMAT.exec(raw);
  if (match === null) {
    return err({ kind: "format" });
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysIn(year, month)) {
    return err({ kind: "day" });
  }
  return ok(raw as CalendarDate);
}
