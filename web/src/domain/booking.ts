// Booking for the lesson form: the default start time, clashes and the order
// of clients by recency. A lesson occupies [startsAt, startsAt +
// duration minutes), the end is not included; half hours are UTC.
import { isArchived, isTakenOff } from "./archive.ts";
import type { ClientState, LessonState, State } from "./fold.ts";
import { type EventKey, eventOrder } from "./journal.ts";
import { err, type Result } from "./result.ts";
import { type Time, time } from "./time.brand.ts";

// The longest lesson, minutes: a day (provisional). nextFreeSlot steps
// over a lesson by half hours, and a lesson in the journal stays there: an absurd one would hang the form for good.
export const MAX_DURATION = 1440;

const MINUTE = 60_000;
const HALF = 30 * MINUTE;

// Anything that takes a place in the day: `duration` is minutes.
export type Busy = { readonly startsAt: Time; readonly duration: number };

export type SlotError = { readonly kind: "duration" } | { readonly kind: "range" };

function endOf(lesson: Busy): number {
  return lesson.startsAt + lesson.duration * MINUTE;
}

// Two lessons clash when each starts before the other ends; touching ends do not.
export function overlaps(lessons: Iterable<Busy>, startsAt: Time, duration: number): boolean {
  const end = startsAt + duration * MINUTE;
  for (const lesson of lessons) {
    if (lesson.startsAt < end && startsAt < endOf(lesson)) {
      return true;
    }
  }
  return false;
}

// The first half hour strictly after `now` that the lesson does not clash with.
// No working hours and no night: the first slice has none.
export function nextFreeSlot(
  lessons: Iterable<Busy>,
  now: Time,
  duration: number,
): Result<Time, SlotError> {
  if (!Number.isSafeInteger(duration) || duration <= 0) {
    return err({ kind: "duration" });
  }
  // `lessons` may be a one-shot iterable: walk it once, then per candidate.
  const busy = [...lessons];
  let slot: Result<Time, SlotError> = time((Math.floor(now / HALF) + 1) * HALF);
  while (slot.ok && overlaps(busy, slot.value, duration)) {
    slot = time(slot.value + HALF);
  }
  return slot;
}

// The lessons that take their time: all but those the archive of their client
// took off the schedule.
export function busyLessons(state: State, now: Time): readonly LessonState[] {
  return [...state.lessons.values()].filter((l) => {
    const client = state.clients.get(l.client);
    return client === undefined || !isTakenOff(client, l.startsAt, now);
  });
}

// All clients but those in the archive, the most recent first: by the client's last journal event in
// `eventOrder` (State.recent). A voided event still counts: the master did
// work with that client; a void itself does not. A client the state does not
// know (its creation was voided) is left out; one with no event goes last, by
// id.
export function clientsByRecency(state: State): readonly ClientState[] {
  const dated: { readonly client: ClientState; readonly event: EventKey }[] = [];
  const undated: ClientState[] = [];
  for (const client of state.clients.values()) {
    if (isArchived(client)) {
      continue;
    }
    const event = state.recent.get(client.id);
    if (event === undefined) {
      undated.push(client);
    } else {
      dated.push({ client, event });
    }
  }
  dated.sort((a, b) => eventOrder(b.event, a.event));
  undated.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const ordered: ClientState[] = dated.map((d) => d.client);
  for (const client of undated) {
    ordered.push(client);
  }
  return ordered;
}
