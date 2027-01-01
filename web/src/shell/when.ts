// Moments as the master reads them, in the locale of the page and the time
// zone of the device (the master's own zone is a workspace setting to come).
import type { Time } from "../domain/time.brand.ts";

// Closer than this, a weekday names one date only.
const WEEKDAY_SPAN = 6 * 24 * 60 * 60_000;

// The next lesson in a panel row: «ср 18:00» within the coming six days, the
// date and time («22.12, 10:00») further on.
export function formatNext(at: Time, now: Time, locale: string, timeZone?: string): string {
  const zone = timeZone === undefined ? {} : { timeZone };
  const options: Intl.DateTimeFormatOptions =
    at - now < WEEKDAY_SPAN
      ? { weekday: "short", hour: "2-digit", minute: "2-digit", ...zone }
      : { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", ...zone };
  return new Intl.DateTimeFormat(locale, options).format(at);
}

// A calendar date in words, "2026-12-17" → «17 декабря», with the weekday
// «чт, 17 декабря». The date has no zone: it is read and shown in UTC.
export function formatDay(date: string, locale: string, hasWeekday: boolean): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    ...(hasWeekday ? { weekday: "short" } : {}),
    timeZone: "UTC",
  }).format(Date.parse(`${date}T00:00Z`));
}

// The moment of a past fact in a list, «02.12, 18:40»: the date always, so a
// payment of another day is not taken for today's.
export function formatPast(at: Time, locale: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    ...(timeZone === undefined ? {} : { timeZone }),
  }).format(at);
}
