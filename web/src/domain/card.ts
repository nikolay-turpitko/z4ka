// The client card from the folded state: the
// client's panel row for the summary, the blocks, the lessons to come and the
// history. Rules «пока так» (provisional): a block
// is current while it has lessons left or is owed for lessons taken; the
// start alone parts the lessons — not started yet: to come, at most UPCOMING of
// them; started: the history, all of them — held or not, so that a mark set or
// taken off leaves the lesson in its place.
import { isArchived, isTakenOff } from "./archive.ts";
import { prepaidLessons } from "./debt.ts";
import { type BlockState, fifoBlocks, type State } from "./fold.ts";
import type { ClientId, EventId, LessonId, PaymentId } from "./ids.brand.ts";
import type { ReceiptStatus } from "./journal.ts";
import type { Money } from "./money.brand.ts";
import { clientRow, PANEL_DEFAULTS, type PanelOptions, type PanelRow } from "./panel.ts";
import type { Time } from "./time.brand.ts";

const UPCOMING = 3;

// canHold: the lesson is not held and may be marked now, as in the schedule: it
// has started or starts within holdAhead. completion: the mark a void names;
// null: not held.
export type CardLesson = {
  readonly id: LessonId;
  readonly startsAt: Time;
  readonly canHold: boolean;
  readonly completion: EventId | null;
};

// lessons: all the lessons the payment covers, over its parts; event: the one a
// void of the payment names.
export type CardPayment = {
  readonly id: PaymentId;
  readonly event: EventId;
  readonly paidAt: Time;
  readonly total: Money;
  readonly lessons: number;
  readonly receiptStatus: ReceiptStatus;
};

// blocks: current ones, the oldest first, as FIFO uses them; pastBlocks: the
// newest first. upcoming: the nearest first; history and payments: the latest
// first. planned: all the lessons to come, not only the nearest; prepaid: the
// lessons paid ahead, over the blocks.
export type ClientCard = {
  readonly row: PanelRow;
  readonly isArchived: boolean;
  readonly planned: number;
  readonly prepaid: number;
  readonly notes: string;
  readonly blocks: readonly BlockState[];
  readonly pastBlocks: readonly BlockState[];
  readonly upcoming: readonly CardLesson[];
  readonly history: readonly CardLesson[];
  readonly payments: readonly CardPayment[];
};

function isCurrent(b: BlockState): boolean {
  return b.attended < b.purchased || b.paid < b.attended;
}

// A block sold by mistake may be removed (its sale voided) while it is only a
// sale: no lesson taken from it, no lesson paid and no money received for it. A
// payment is cancelled first, so no money is left without its block.
export function canRemove(b: BlockState): boolean {
  return b.attended === 0 && b.paid === 0 && b.paidAmount === 0;
}

// By the moment, then by id, so every device lists the same.
function byStart<T extends { readonly id: LessonId; readonly startsAt: Time }>(a: T, b: T): number {
  if (a.startsAt !== b.startsAt) {
    return a.startsAt - b.startsAt;
  }
  if (a.id === b.id) {
    return 0;
  }
  return a.id < b.id ? -1 : 1;
}

export function clientCard(
  s: State,
  client: ClientId,
  now: Time,
  options: PanelOptions = PANEL_DEFAULTS,
): ClientCard | null {
  const c = s.clients.get(client);
  if (c === undefined) {
    return null;
  }
  const own = fifoBlocks(s.blocks, client);
  const upcoming: CardLesson[] = [];
  const history: CardLesson[] = [];
  for (const l of s.lessons.values()) {
    if (l.client !== client || isTakenOff(c, l.startsAt, now)) {
      continue;
    }
    (l.startsAt > now ? upcoming : history).push({
      id: l.id,
      startsAt: l.startsAt,
      canHold: l.status === "planned" && l.startsAt <= now + options.holdAhead,
      completion: l.completion,
    });
  }
  // Of one moment — the later recorded first: the map keeps the journal order.
  const payments = [...s.payments.values()]
    .filter((p) => p.client === client)
    .reverse()
    .sort((a, b) => b.paidAt - a.paidAt)
    .map(
      (p): CardPayment => ({
        id: p.id,
        event: p.event,
        paidAt: p.paidAt,
        total: p.total,
        lessons: p.parts.reduce((n, part) => n + part.lessons_count, 0),
        receiptStatus: p.receiptStatus,
      }),
    );
  return {
    row: clientRow(s, c, now, options),
    isArchived: isArchived(c),
    planned: upcoming.length,
    prepaid: own.reduce((n, b) => n + prepaidLessons(b), 0),
    notes: c.notes,
    blocks: own.filter(isCurrent),
    pastBlocks: own.filter((b) => !isCurrent(b)).reverse(),
    upcoming: upcoming.sort(byStart).slice(0, UPCOMING),
    history: history.sort((a, b) => byStart(b, a)),
    payments,
  };
}
