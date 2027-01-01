// The «Расписание» screen on the journal: reads the events through the store
// port, folds them, builds the bind view of the days and marks lessons held.
// Words come from the catalog in the markup; the view carries only names,
// formatted dates and times, and flags.
import type { Action, ActionContext } from "../bind/bind.ts";
import type { JournalEvent } from "../domain/journal.ts";
import { type ScheduleDay, scheduleDays } from "../domain/schedule.ts";
import type { Time } from "../domain/time.brand.ts";
import { type EnvelopeDeps, newEnvelope } from "./envelope.ts";
import { type LocalParts, localPartsOf } from "./local_time.ts";
import type { Serial } from "./serial.ts";
import { type JournalStore, refusal } from "./store.ts";
import { formatDay } from "./when.ts";

// One row of data-list="lessons"; `key` is the lesson id.
export type ScheduleLessonView = {
  readonly key: string;
  readonly time: string;
  readonly alias: string;
  readonly isHeld: boolean;
  readonly canHold: boolean;
  // The «Состоялось» switch: a lesson to mark now or one already held.
  readonly canSwitch: boolean;
};

// One row of data-list="schedule.days"; `key` is the date, "2026-12-17", and
// `date` is the same in words. isNear: today or tomorrow, named by a word.
export type ScheduleDayView = {
  readonly key: string;
  readonly date: string;
  readonly isToday: boolean;
  readonly isTomorrow: boolean;
  readonly isNear: boolean;
  readonly isEmpty: boolean;
  readonly lessons: readonly ScheduleLessonView[];
};

export type ScheduleView = { readonly days: readonly ScheduleDayView[] };

export type ScheduleDeps = EnvelopeDeps & {
  readonly store: JournalStore;
  // The page's one queue of writes (src/shell/serial.ts).
  readonly writes: Serial;
  readonly now: () => Time;
  readonly locale: string;
  // The device's zone when absent.
  readonly timeZone?: string;
  // A mark was taken off here: the master is told what that means.
  readonly onUnmarked: () => void;
  // A lesson was marked or unmarked here: the other screens draw themselves again.
  readonly onHeld: () => Promise<void>;
  readonly show: (view: ScheduleView) => void;
  // The field takes the view's value at the next show, touched or in focus.
  readonly reset: (el: Element) => void;
};

export type ScheduleScreen = {
  readonly actions: Readonly<Record<"setLessonHeld", Action>>;
  refresh(): Promise<ScheduleView>;
};

// scheduleDays gives today first and tomorrow second, always.
function dayView(
  day: ScheduleDay,
  index: number,
  locale: string,
  partsOf: (at: Time) => LocalParts,
): ScheduleDayView {
  const isNear = index < 2;
  return {
    key: day.date,
    date: formatDay(day.date, locale, !isNear),
    isToday: index === 0,
    isTomorrow: index === 1,
    isNear,
    isEmpty: day.lessons.length === 0,
    lessons: day.lessons.map((l) => ({
      key: l.id,
      time: partsOf(l.startsAt).time,
      alias: l.alias,
      isHeld: l.isHeld,
      canHold: l.canHold,
      canSwitch: l.canHold || l.isHeld,
    })),
  };
}

export function scheduleScreen(deps: ScheduleDeps): ScheduleScreen {
  async function daysNow(): Promise<{
    readonly days: readonly ScheduleDay[];
    readonly now: Time;
    readonly partsOf: (at: Time) => LocalParts;
  }> {
    const state = await deps.store.state();
    const now = deps.now();
    const partsOf = localPartsOf(deps.timeZone);
    const days = scheduleDays(state, now, (at) => partsOf(at).date);
    return { days, now, partsOf };
  }

  async function refresh(): Promise<ScheduleView> {
    const { days, partsOf } = await daysNow();
    const view = { days: days.map((day, index) => dayView(day, index, deps.locale, partsOf)) };
    deps.show(view);
    return view;
  }

  // The «Состоялось» switch of a row: on writes lesson.completed, off voids
  // the mark itself (event.voided, the completion as data.event_id).
  async function setLessonHeld(ctx: ActionContext): Promise<void> {
    const key = ctx.key;
    if (key === undefined) {
      throw new Error("setLessonHeld: used outside a lesson row");
    }
    if (!(ctx.element instanceof HTMLInputElement)) {
      throw new Error("setLessonHeld: not a switch");
    }
    const el = ctx.element;
    const want = el.checked;
    const written = await deps.writes(async () => {
      const { days, now } = await daysNow();
      const lesson = days.flatMap((d) => d.lessons).find((l) => l.id === key);
      if (lesson === undefined) {
        // The row changed since it was drawn: nothing to mark any more.
        return false;
      }
      let event: JournalEvent | null = null;
      if (want) {
        if (lesson.canHold) {
          event = {
            ...newEnvelope(await deps.store.head(deps.device), now, deps),
            type: "lesson.completed",
            data: { lesson_id: lesson.id, occurred_at: now },
          };
        }
      } else if (lesson.isHeld && lesson.completion !== null) {
        event = {
          ...newEnvelope(await deps.store.head(deps.device), now, deps),
          type: "event.voided",
          data: { event_id: lesson.completion, reason: "" },
        };
      }
      if (event === null) {
        return false;
      }
      const saved = await deps.store.append([event]);
      if (!saved.ok) {
        throw new Error(`setLessonHeld: ${refusal(saved.error)}`);
      }
      return true;
    });
    // The switch stands as the fresh view says, not as the touch left it.
    deps.reset(el);
    await refresh();
    if (written) {
      if (!want) {
        deps.onUnmarked();
      }
      await deps.onHeld();
    }
  }

  return { actions: { setLessonHeld }, refresh };
}
