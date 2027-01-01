// The local date and time of a form ↔ a moment. The fields take and give
// text («2026-12-15», «10:30»); the zone is the device's unless given (the
// master's own zone is a workspace setting to come).
import { type CalendarDate, calendarDate } from "../domain/date.brand.ts";
import { type Time, time } from "../domain/time.brand.ts";

// As <input type="date"> and <input type="time"> hold them.
export type LocalParts = { readonly date: string; readonly time: string };

const DAY = 24 * 60 * 60_000;

function formatOf(timeZone?: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat("en-US", {
    calendar: "gregory",
    numberingSystem: "latn",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone === undefined ? {} : { timeZone }),
  });
}

function partsIn(format: Intl.DateTimeFormat, at: number): LocalParts {
  const p: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
  for (const { type, value } of format.formatToParts(at)) {
    p[type] = value;
  }
  return {
    date: `${(p.year ?? "").padStart(4, "0")}-${p.month}-${p.day}`,
    time: `${p.hour}:${p.minute}`,
  };
}

function asUtc(p: LocalParts): number {
  return Date.parse(`${p.date}T${p.time}Z`);
}

export function localParts(at: Time, timeZone?: string): LocalParts {
  return localPartsOf(timeZone)(at);
}

// The calendar date of a moment, for a fact that has a day and no time.
export function localDate(at: Time, timeZone?: string): CalendarDate {
  const date = calendarDate(localParts(at, timeZone).date);
  if (!date.ok) {
    throw new Error(`localDate: the moment ${at} has no four-digit year`);
  }
  return date.value;
}

// localParts for many moments: one formatter for all of them, since making it
// costs far more than using it. Not to be kept between reads: without a zone
// it holds the device's zone of the moment it was made.
export function localPartsOf(timeZone?: string): (at: Time) => LocalParts {
  const format = formatOf(timeZone);
  return (at) => partsIn(format, at);
}

// Every moment the zone shows as this date and time, the earliest first: one
// as a rule, none for a time the clocks skip or for text that is no date or
// time, two for a time they repeat.
export function momentsOf(local: LocalParts, timeZone?: string): readonly Time[] {
  const wall = asUtc(local);
  if (Number.isNaN(wall)) {
    return [];
  }
  const format = formatOf(timeZone);
  // The zone's offsets a day before and a day after: they differ only around
  // a change of the clocks, and one of them is in force at the moment sought.
  const offsets = new Set(
    [wall - DAY, wall + DAY].map(
      (t) => asUtc(partsIn(format, t)) - Math.floor(t / 60_000) * 60_000,
    ),
  );
  const found: Time[] = [];
  for (const offset of offsets) {
    const at = time(wall - offset);
    if (!at.ok) {
      continue;
    }
    const shown = partsIn(format, at.value);
    if (shown.date === local.date && shown.time === local.time) {
      found.push(at.value);
    }
  }
  return found.sort((a, b) => a - b);
}
