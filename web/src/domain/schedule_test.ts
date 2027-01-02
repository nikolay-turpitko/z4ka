import { assert, assertEquals, assertThrows } from "../testing/assert.ts";
import { HOUR, journal, lesson, MINUTE, ms, T0 } from "./fixture_test.ts";
import { fold } from "./fold.ts";
import { datesFrom, type ScheduleDay, type ScheduleLesson, scheduleDays } from "./schedule.ts";

// Moscow: UTC+3, no daylight saving since 2014.
const moscow = (at: number): string => new Date(at + 3 * HOUR).toISOString().slice(0, 10);

const days = (j: ReturnType<typeof journal>): readonly ScheduleDay[] =>
  scheduleDays(fold(j.events), ms(T0), moscow);

// The date of the day that carries lesson `n`, or undefined when nowhere.
function dayOf(list: readonly ScheduleDay[], n: number): string | undefined {
  const id = lesson(n);
  for (const day of list) {
    if (day.lessons.some((l) => l.id === id)) {
      return day.date;
    }
  }
  return undefined;
}

// The schedule row of lesson `n`, or undefined when nowhere.
function rowOf(list: readonly ScheduleDay[], n: number): ScheduleLesson | undefined {
  const id = lesson(n);
  for (const day of list) {
    const found = day.lessons.find((l) => l.id === id);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

Deno.test("scheduleDays: today and tomorrow are there without lessons", () => {
  const j = journal();
  assertEquals(days(j), [
    { date: "2026-12-01", lessons: [] },
    { date: "2026-12-02", lessons: [] },
  ]);
});

Deno.test("datesFrom: calendar days across months and leap days", () => {
  assertEquals(datesFrom("2026-12-30", 4), [
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
    "2027-01-02",
  ]);
  assertEquals(datesFrom("2026-02-27", 3), ["2026-02-27", "2026-02-28", "2026-03-01"]);
  assertEquals(datesFrom("2028-02-28", 2), ["2028-02-28", "2028-02-29"]);
  assertEquals(datesFrom("2026-12-15", 1), ["2026-12-15"]);
  assertThrows(() => datesFrom("15.12.2026", 2));
  assertThrows(() => datesFrom("2026-02-30", 2));
});

Deno.test("scheduleDays: a lesson belongs to the day of its start", () => {
  const today = journal();
  today.client(1, "Лань");
  today.lesson(1, 1, Date.UTC(2026, 11, 1, 20, 59));
  assertEquals(dayOf(days(today), 1), "2026-12-01");

  const tomorrow = journal();
  tomorrow.client(1, "Лань");
  tomorrow.lesson(1, 1, Date.UTC(2026, 11, 1, 21, 0));
  assertEquals(dayOf(days(tomorrow), 1), "2026-12-02");

  const midnight = journal();
  midnight.client(1, "Лань");
  midnight.lesson(1, 1, Date.UTC(2026, 10, 30, 21, 0));
  assertEquals(dayOf(days(midnight), 1), "2026-12-01");

  const yesterday = journal();
  yesterday.client(1, "Лань");
  yesterday.lesson(1, 1, Date.UTC(2026, 10, 30, 20, 59));
  assertEquals(dayOf(days(yesterday), 1), undefined);
});

Deno.test("scheduleDays: the last day is the 14th from today", () => {
  const last = journal();
  last.client(1, "Лань");
  last.lesson(1, 1, Date.UTC(2026, 11, 14, 20, 59));
  assertEquals(dayOf(days(last), 1), "2026-12-14");

  const beyond = journal();
  beyond.client(1, "Лань");
  beyond.lesson(1, 1, Date.UTC(2026, 11, 14, 21, 0));
  assertEquals(dayOf(days(beyond), 1), undefined);
});

Deno.test("scheduleDays: only days with lessons come after tomorrow", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, Date.UTC(2026, 11, 5, 10, 0));
  assertEquals(
    days(j).map((d) => d.date),
    ["2026-12-01", "2026-12-02", "2026-12-05"],
  );
});

Deno.test("scheduleDays: lessons by start, then by id; days by date", () => {
  const byTime = journal();
  byTime.client(1, "Лань");
  byTime.lesson(2, 1, Date.UTC(2026, 11, 1, 15, 0));
  byTime.lesson(1, 1, Date.UTC(2026, 11, 1, 10, 0));
  assertEquals(
    days(byTime)[0]?.lessons.map((l) => l.id),
    [lesson(1), lesson(2)],
  );

  const byId = journal();
  byId.client(1, "Лань");
  byId.lesson(2, 1, Date.UTC(2026, 11, 1, 10, 0));
  byId.lesson(1, 1, Date.UTC(2026, 11, 1, 10, 0));
  assertEquals(
    days(byId)[0]?.lessons.map((l) => l.id),
    [lesson(1), lesson(2)],
  );

  const farFirst = journal();
  farFirst.client(1, "Лань");
  farFirst.lesson(1, 1, Date.UTC(2026, 11, 5, 10, 0));
  farFirst.lesson(2, 1, Date.UTC(2026, 11, 1, 10, 0));
  assertEquals(
    days(farFirst).map((d) => d.date),
    ["2026-12-01", "2026-12-02", "2026-12-05"],
  );
});

Deno.test("scheduleDays: canHold of a planned lesson up to 30 minutes ahead", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 - 3 * HOUR);
  j.lesson(2, 1, T0);
  j.lesson(3, 1, T0 + 30 * MINUTE);
  j.lesson(4, 1, T0 + 30 * MINUTE + 1);
  const list = days(j)[0]?.lessons ?? [];
  assertEquals(
    list.map((l) => l.canHold),
    [true, true, true, false],
  );
});

Deno.test("scheduleDays: a held lesson stays, planned is not held", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 - HOUR);
  j.completed(1);
  j.lesson(2, 1, T0 + HOUR);
  const list = days(j)[0]?.lessons ?? [];
  assertEquals(
    list.map((l) => [l.id, l.isHeld, l.canHold]),
    [
      [lesson(1), true, false],
      [lesson(2), false, false],
    ],
  );
});

Deno.test("scheduleDays: a lesson carries the id of its completion", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 - HOUR);
  j.lesson(2, 1, T0 + HOUR);
  assertEquals(rowOf(days(j), 1)?.completion, null, "a planned lesson has no completion");
  assertEquals(rowOf(days(j), 2)?.completion, null);

  j.completed(1);
  const mark = fold(j.events).lessons.get(lesson(1))?.completion;
  if (mark === undefined || mark === null) {
    throw new Error("lesson 1 is not held");
  }
  assertEquals(rowOf(days(j), 1)?.completion, mark, "the id of the mark");

  j.voided(mark);
  const back = rowOf(days(j), 1);
  assertEquals(back?.completion, null, "a voided mark leaves no completion");
  assertEquals(back?.isHeld, false, "the lesson is planned again");

  j.completed(1);
  const again = fold(j.events).lessons.get(lesson(1))?.completion;
  if (again === undefined || again === null) {
    throw new Error("lesson 1 is not held again");
  }
  assertEquals(rowOf(days(j), 1)?.completion, again, "the id of the new mark");
  assert(again !== mark, "a new mark has a new id");
});

Deno.test("scheduleDays: a lesson marked held a day later stays on the day of its start", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 + HOUR);
  j.completed(1, { occurredAt: T0 + 25 * HOUR });
  assertEquals(dayOf(days(j), 1), "2026-12-01");
});

Deno.test("scheduleDays: each lesson carries its client's alias", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.lesson(2, 2, T0 + HOUR);
  j.lesson(1, 1, T0);
  assertEquals(
    days(j)[0]?.lessons.map((l) => l.alias),
    ["Лань", "Мощный лев"],
  );
});

Deno.test("scheduleDays: a lesson of a voided client is skipped", () => {
  const j = journal();
  const first = j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.lesson(1, 1, T0 + HOUR);
  j.lesson(2, 2, T0 + 2 * HOUR);
  j.voided(first);
  assertEquals(
    days(j)[0]?.lessons.map((l) => l.id),
    [lesson(2)],
  );
});

Deno.test("scheduleDays: a DST day is one calendar day", () => {
  // Before 2026-10-25 01:00 UTC the offset is +2, after it +1.
  const local = (at: number): string => {
    const offset = at < Date.UTC(2026, 9, 25, 1, 0) ? 2 * HOUR : HOUR;
    return new Date(at + offset).toISOString().slice(0, 10);
  };
  const now = Date.UTC(2026, 9, 24, 22, 30);
  const list = scheduleDays(fold(journal().events), ms(now), local);
  assertEquals(
    list.map((d) => d.date),
    ["2026-10-25", "2026-10-26"],
  );
});

// Each row carries the id of its own mark — a mark never shows on another
// lesson's row, a planned neighbour after a held lesson stays null.
Deno.test("scheduleDays: each lesson carries the id of its own completion", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 - 2 * HOUR);
  j.lesson(2, 1, T0 - HOUR);
  j.lesson(3, 1, T0 + HOUR);
  j.completed(1);
  assertEquals(
    rowOf(days(j), 2)?.completion,
    null,
    "a planned lesson after a held one has no completion",
  );
  assertEquals(rowOf(days(j), 3)?.completion, null);

  j.completed(2);
  const state = fold(j.events);
  const first = state.lessons.get(lesson(1))?.completion;
  const second = state.lessons.get(lesson(2))?.completion;
  assert(first != null && second != null && first !== second, "two marks, two ids");
  const list = days(j);
  assertEquals(rowOf(list, 1)?.completion, first, "lesson 1 carries its own mark");
  assertEquals(rowOf(list, 2)?.completion, second, "lesson 2 carries its own mark");
  assertEquals(rowOf(list, 3)?.completion, null);
});

// A mark is shown whenever the lesson is held, wherever its start lies: a
// lesson held ahead of its start (within holdAhead) or just after it carries
// the id too.
Deno.test("scheduleDays: a lesson held ahead of its start carries its completion", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 + 30 * MINUTE);
  j.lesson(2, 1, T0 - 10 * MINUTE);
  j.completed(1);
  j.completed(2);
  const state = fold(j.events);
  const list = days(j);
  assertEquals(rowOf(list, 1)?.completion, state.lessons.get(lesson(1))?.completion ?? "not held");
  assertEquals(rowOf(list, 2)?.completion, state.lessons.get(lesson(2))?.completion ?? "not held");
});

Deno.test("scheduleDays: a client in the archive loses the lessons to come, the started ones stay", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.lesson(1, 1, T0 - HOUR);
  j.lesson(2, 1, T0 + HOUR);
  j.lesson(3, 2, T0 + HOUR);
  j.clientChanged(1, "archived");
  const there = () => [1, 2, 3].map((n) => dayOf(days(j), n) !== undefined);
  assertEquals(there(), [true, false, true]);
  j.clientChanged(1, "active");
  assertEquals(there(), [true, true, true], "back with the client");
});
