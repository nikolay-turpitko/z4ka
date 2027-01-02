// The schedule days: from the folded state, 14 calendar days with their
// lessons. Days are calendar dates of the
// caller's time zone, the day of a lesson is the day of its start, «сегодня»
// and «завтра» are always there, other days only with lessons.
import { isTakenOff } from "./archive.ts";
import type { State } from "./fold.ts";
import type { EventId, LessonId } from "./ids.brand.ts";
import { PANEL_DEFAULTS } from "./panel.ts";
import type { Time } from "./time.brand.ts";

const DAYS = 14;
const DAY = 24 * 60 * 60_000;

export type ScheduleLesson = {
  readonly id: LessonId;
  readonly alias: string;
  readonly startsAt: Time;
  readonly isHeld: boolean;
  readonly canHold: boolean;
  // The id of the completion event, the one a void of the mark names; null
  // while the lesson is planned.
  readonly completion: EventId | null;
};
export type ScheduleDay = { readonly date: string; readonly lessons: readonly ScheduleLesson[] };

// `count` dates from `first` on, `first` included. Not a date — a program
// error (throw). Dates are counted on the calendar, not by adding 24 hours to
// a local moment: a DST day is 25 hours long.
export function datesFrom(first: string, count: number): readonly string[] {
  const parsed = Date.parse(first);
  if (Number.isNaN(parsed) || new Date(parsed).toISOString().slice(0, 10) !== first) {
    throw new Error(`datesFrom: not a date ${JSON.stringify(first)}`);
  }
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(new Date(parsed + i * DAY).toISOString().slice(0, 10));
  }
  return dates;
}

// Lessons of a day by start, at equal starts by id as text.
function byStart(a: ScheduleLesson, b: ScheduleLesson): number {
  if (a.startsAt !== b.startsAt) {
    return a.startsAt - b.startsAt;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

export function scheduleDays(
  state: State,
  now: Time,
  dateOf: (at: Time) => string,
): readonly ScheduleDay[] {
  const dates = datesFrom(dateOf(now), DAYS);
  const inRange = new Set(dates);
  const byDate = new Map<string, ScheduleLesson[]>();
  for (const l of state.lessons.values()) {
    // A lesson of a client the state does not know (the creation was voided)
    // is skipped, as on the panel; so is one the archive takes off.
    const client = state.clients.get(l.client);
    if (client === undefined || isTakenOff(client, l.startsAt, now)) {
      continue;
    }
    const date = dateOf(l.startsAt);
    if (!inRange.has(date)) {
      continue;
    }
    const lesson: ScheduleLesson = {
      id: l.id,
      alias: client.alias,
      startsAt: l.startsAt,
      isHeld: l.status === "completed",
      canHold: l.status === "planned" && l.startsAt <= now + PANEL_DEFAULTS.holdAhead,
      completion: l.completion,
    };
    const day = byDate.get(date);
    if (day === undefined) {
      byDate.set(date, [lesson]);
    } else {
      day.push(lesson);
    }
  }
  const days: ScheduleDay[] = [];
  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    if (date === undefined) {
      continue;
    }
    const lessons = byDate.get(date) ?? [];
    // Today and tomorrow are always shown, even without lessons.
    if (i > 1 && lessons.length === 0) {
      continue;
    }
    days.push({ date, lessons: lessons.sort(byStart) });
  }
  return days;
}
