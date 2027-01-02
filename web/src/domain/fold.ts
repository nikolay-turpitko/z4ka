// The fold journal → state: what the clients panel needs.
// A completed lesson charges one lesson of the client's oldest block with
// lessons left (fifoBlocks); the block of a charge is computed here, not stored in the
// event, so voiding an earlier fact recomputes FIFO;
// a voided event is as if it never happened, and a voided void
// restores its target (voidedIds).
import type { CalendarDate } from "./date.brand.ts";
import type { BlockId, ClientId, EventId, LessonId, PaymentId } from "./ids.brand.ts";
import {
  type ClientStatus,
  type EventKey,
  eventOrder,
  type JournalEvent,
  type NonEmpty,
  type PaymentPart,
  type ReceiptStatus,
} from "./journal.ts";
import { addMoney, type Money, ZERO_MONEY } from "./money.brand.ts";
import type { Time } from "./time.brand.ts";

// `status`: the last one of client.changed, else active.
export type ClientState = {
  readonly id: ClientId;
  readonly alias: string;
  readonly notes: string;
  readonly status: ClientStatus;
};

// `attended`: lessons charged; `paid`: lessons covered by payments;
// `price`: the price of the whole block; `paidAmount`: money received
// for the block, which does not follow `paid` and may exceed `price`; `event`:
// the sale itself, the one a void of the block names.
export type BlockState = {
  readonly id: BlockId;
  readonly event: EventId;
  readonly client: ClientId;
  readonly purchased: number;
  readonly purchasedOn: CalendarDate;
  readonly attended: number;
  readonly paid: number;
  readonly price: Money;
  readonly paidAmount: Money;
};

// `duration`: minutes; `block`: the block the lesson was
// charged to, null when not charged; `completedAt`: the moment the lesson took
// place, from the completion's `occurred_at`, null while planned;
// `completion`: the id of that completion event, the one a void of the mark
// names, null while planned.
export type LessonState = {
  readonly id: LessonId;
  readonly client: ClientId;
  readonly startsAt: Time;
  readonly duration: number;
  readonly status: "planned" | "completed";
  readonly block: BlockId | null;
  readonly completedAt: Time | null;
  readonly completion: EventId | null;
};

// `total`: the sum of the parts. The receipt status and the note are the last
// ones of payment.changed, else those of the record. `event`: the record, the
// one a void of the payment names.
export type PaymentState = {
  readonly id: PaymentId;
  readonly event: EventId;
  readonly client: ClientId;
  readonly total: Money;
  readonly parts: NonEmpty<PaymentPart>;
  readonly paidAt: Time;
  readonly receiptStatus: ReceiptStatus;
  readonly note: string;
};

// Each map keeps the order of the journal: an entry stands where the event
// that made it stands. `recent`: the last event of each client (eventOrder),
// voided or not, a void itself left out (ownersOf); the list of clients by
// recency reads it.
export type State = {
  readonly clients: ReadonlyMap<ClientId, ClientState>;
  readonly blocks: ReadonlyMap<BlockId, BlockState>;
  readonly lessons: ReadonlyMap<LessonId, LessonState>;
  readonly payments: ReadonlyMap<PaymentId, PaymentState>;
  readonly recent: ReadonlyMap<ClientId, EventKey>;
};

// The event that made each entry of the state, by the kind of the entry:
// the place of the entry in the journal order (the state by client puts the
// entries of all clients back in that order, src/domain/parts.ts).
export type Origins = {
  readonly clients: ReadonlyMap<ClientId, EventKey>;
  readonly blocks: ReadonlyMap<BlockId, EventKey>;
  readonly lessons: ReadonlyMap<LessonId, EventKey>;
  readonly payments: ReadonlyMap<PaymentId, EventKey>;
};

// The client an event belongs to; null — none: it names a lesson, a payment
// or an event the journal does not have. Found wherever the named thing
// stands in the journal, not only before the event: a void and its target,
// a completion and its lesson are always folded together, whatever order
// the devices wrote them in. A lesson and a payment belong to the client
// their creation names (two creations of one id name one client: a series
// on two devices; another client's id comes only from forged events, and
// the first creation in eventOrder decides).
export type Owners = {
  readonly lesson: (id: LessonId) => ClientId | null;
  readonly payment: (id: PaymentId) => ClientId | null;
  readonly event: (id: EventId) => ClientId | null;
};

export const NO_OWNERS: Owners = { lesson: () => null, payment: () => null, event: () => null };

// The owners of `events`, looked up among them first, then in `known` (the
// journal a batch is added to). A chain of voids follows its targets; a
// cycle, which only forged ids make, has no owner.
export function ownersOf(
  events: readonly JournalEvent[],
  known: Owners = NO_OWNERS,
): ReadonlyMap<EventId, ClientId | null> {
  const sorted = [...events].sort(eventOrder);
  const lessons = new Map<LessonId, ClientId>();
  const payments = new Map<PaymentId, ClientId>();
  const byId = new Map<EventId, JournalEvent>();
  for (const e of sorted) {
    byId.set(e.id, e);
    if (e.type === "lesson.created" && !lessons.has(e.data.id)) {
      lessons.set(e.data.id, e.data.client_id);
    }
    if (e.type === "payment.recorded" && !payments.has(e.data.id)) {
      payments.set(e.data.id, e.data.client_id);
    }
  }
  const out = new Map<EventId, ClientId | null>();
  const walking = new Set<EventId>();
  const owner = (e: JournalEvent): ClientId | null => {
    const found = out.get(e.id);
    if (found !== undefined) {
      return found;
    }
    let o: ClientId | null;
    switch (e.type) {
      case "client.created":
        o = e.data.id;
        break;
      case "client.changed":
      case "block.created":
      case "lesson.created":
      case "payment.recorded":
        o = e.data.client_id;
        break;
      case "lesson.completed":
        o = lessons.get(e.data.lesson_id) ?? known.lesson(e.data.lesson_id);
        break;
      case "payment.changed":
        o = payments.get(e.data.payment_id) ?? known.payment(e.data.payment_id);
        break;
      case "event.voided": {
        const target = byId.get(e.data.event_id);
        if (target === undefined) {
          o = known.event(e.data.event_id);
        } else if (walking.has(target.id)) {
          o = null;
        } else {
          walking.add(e.id);
          o = owner(target);
          walking.delete(e.id);
        }
        break;
      }
    }
    out.set(e.id, o);
    return o;
  };
  for (const e of sorted) {
    owner(e);
  }
  return out;
}

// The input and the boundary (decodeEvent) take no payment over MAX_SUM, so a
// sum past the range is a program error: it needs some 90 000 of the largest
// payments for one block. The lessons paid, at most MAX_PARTS a part, are
// further still from the range and are added without a check.
function sumOrThrow(a: Money, b: Money, what: string): Money {
  const sum = addMoney(a, b);
  if (!sum.ok) {
    throw new Error(`fold: ${what} out of range`);
  }
  return sum.value;
}

// Ids of the events that are voided. A void is a fact, and a
// fact can be voided, so a void can be voided too: an event is voided
// while at least one void naming it is itself not voided; voiding a void
// restores its target. Provisional rule: the spec is silent on chains.
// A cycle of voids can only come from forged ids; a void met again on its own
// path counts as not voided there, so the walk ends.
function voidedIds(sorted: readonly JournalEvent[]): ReadonlySet<EventId> {
  const voidsOf = new Map<EventId, EventId[]>();
  for (const e of sorted) {
    if (e.type === "event.voided") {
      const list = voidsOf.get(e.data.event_id);
      if (list === undefined) {
        voidsOf.set(e.data.event_id, [e.id]);
      } else {
        list.push(e.id);
      }
    }
  }
  // `path`: the voids walked to reach `id`.
  const isVoided = (id: EventId, path: ReadonlySet<EventId>): boolean =>
    !path.has(id) && (voidsOf.get(id) ?? []).some((v) => !isVoided(v, new Set(path).add(id)));
  const voided = new Set<EventId>();
  for (const e of sorted) {
    if (isVoided(e.id, new Set())) {
      voided.add(e.id);
    }
  }
  return voided;
}

// The client's blocks, the oldest first: by the day of purchase, then in
// journal order. The fold adds the blocks to the map in journal order and the
// sort is stable, so the map's own order settles the blocks of one day.
export function fifoBlocks(
  blocks: ReadonlyMap<BlockId, BlockState>,
  client: ClientId,
): readonly BlockState[] {
  return [...blocks.values()]
    .filter((b) => b.client === client)
    .sort((a, b) => (a.purchasedOn < b.purchasedOn ? -1 : a.purchasedOn > b.purchasedOn ? 1 : 0));
}

// Provisional rule (the spec is silent): a completion with no block to charge
// stays uncharged and is owed; a block sold later takes the client's uncharged
// completions first, in completion order, up to its size. `uncharged` holds
// them in completion order and loses those a block takes.
function backfill(
  b: BlockState,
  uncharged: LessonId[],
  lessons: Map<LessonId, LessonState>,
): BlockState {
  let attended = b.attended;
  const rest: LessonId[] = [];
  for (const id of uncharged) {
    const l = lessons.get(id);
    if (l !== undefined && l.client === b.client && attended < b.purchased) {
      lessons.set(id, { ...l, block: b.id });
      attended += 1;
    } else {
      rest.push(id);
    }
  }
  uncharged.splice(0, uncharged.length, ...rest);
  return { ...b, attended };
}

export function fold(events: readonly JournalEvent[]): State {
  return foldWithOrigins(events).state;
}

export function foldWithOrigins(events: readonly JournalEvent[]): {
  readonly state: State;
  readonly origins: Origins;
} {
  const sorted = [...events].sort(eventOrder);
  const voided = voidedIds(sorted);
  const clients = new Map<ClientId, ClientState>();
  const blocks = new Map<BlockId, BlockState>();
  const lessons = new Map<LessonId, LessonState>();
  const payments = new Map<PaymentId, PaymentState>();
  const origins = {
    clients: new Map<ClientId, EventKey>(),
    blocks: new Map<BlockId, EventKey>(),
    lessons: new Map<LessonId, EventKey>(),
    payments: new Map<PaymentId, EventKey>(),
  };
  const recent = new Map<ClientId, EventKey>();
  const owners = ownersOf(sorted);
  const uncharged: LessonId[] = [];
  for (const e of sorted) {
    // The sorted order makes each event the latest of its client so far.
    const owner = owners.get(e.id) ?? null;
    if (owner !== null && e.type !== "event.voided") {
      recent.set(owner, key(e));
    }
    // An edit cannot be voided, the next edit corrects it.
    if (voided.has(e.id) && e.type !== "payment.changed" && e.type !== "client.changed") {
      continue;
    }
    // Provisional rule (the spec is silent): a repeated creation of a known id
    // is ignored, the first wins; a payment too. Series lessons get the same UUIDv5 id on
    // every device, so two devices may both write one.
    switch (e.type) {
      case "client.created":
        if (!clients.has(e.data.id)) {
          clients.set(e.data.id, {
            id: e.data.id,
            alias: e.data.alias,
            notes: e.data.notes,
            status: "active",
          });
          origins.clients.set(e.data.id, key(e));
        }
        break;
      case "client.changed": {
        // Unknown or voided: nothing to change.
        const c = clients.get(e.data.client_id);
        if (c !== undefined) {
          clients.set(c.id, { ...c, status: e.data.status });
        }
        break;
      }
      case "block.created":
        if (!blocks.has(e.data.id)) {
          const b: BlockState = {
            id: e.data.id,
            event: e.id,
            client: e.data.client_id,
            purchased: e.data.purchased,
            purchasedOn: e.data.purchased_on,
            attended: 0,
            paid: 0,
            price: e.data.price,
            paidAmount: ZERO_MONEY,
          };
          // Known provisional limit: the backfill follows the event order,
          // not purchased_on: a block entered later with an earlier purchase
          // date takes only the completions still uncharged when its event
          // comes, and earlier blocks keep the ones they already took.
          blocks.set(b.id, backfill(b, uncharged, lessons));
          origins.blocks.set(b.id, key(e));
        }
        break;
      case "lesson.created":
        if (!lessons.has(e.data.id)) {
          lessons.set(e.data.id, {
            id: e.data.id,
            client: e.data.client_id,
            startsAt: e.data.starts_at,
            duration: e.data.duration,
            status: "planned",
            block: null,
            completedAt: null,
            completion: null,
          });
          origins.lessons.set(e.data.id, key(e));
        }
        break;
      case "lesson.completed": {
        const l = lessons.get(e.data.lesson_id);
        // A lesson takes place once: a second mark (another device) charges nothing.
        if (l === undefined || l.status === "completed") {
          break;
        }
        const b = fifoBlocks(blocks, l.client).find((x) => x.attended < x.purchased);
        if (b === undefined) {
          uncharged.push(l.id);
        } else {
          blocks.set(b.id, { ...b, attended: b.attended + 1 });
        }
        lessons.set(l.id, {
          ...l,
          status: "completed",
          block: b === undefined ? null : b.id,
          completedAt: e.data.occurred_at,
          completion: e.id,
        });
        break;
      }
      case "payment.recorded": {
        if (payments.has(e.data.id)) {
          break;
        }
        let total = ZERO_MONEY;
        for (const part of e.data.parts) {
          total = sumOrThrow(total, part.amount, `total of payment ${e.data.id}`);
          // Provisional rule (the spec is silent): a part names a block of the
          // payment's own client, or it pays no block — as a block the journal
          // does not have. A form never writes another's block; only a forged
          // event could, and the state by client must not cross clients.
          const b = part.block_id === null ? undefined : blocks.get(part.block_id);
          if (b !== undefined && b.client === e.data.client_id) {
            blocks.set(b.id, {
              ...b,
              paid: b.paid + part.lessons_count,
              paidAmount: sumOrThrow(b.paidAmount, part.amount, `payments of block ${b.id}`),
            });
          }
        }
        payments.set(e.data.id, {
          id: e.data.id,
          event: e.id,
          client: e.data.client_id,
          total,
          parts: e.data.parts,
          paidAt: e.data.paid_at,
          receiptStatus: e.data.receipt_status,
          note: e.data.note,
        });
        origins.payments.set(e.data.id, key(e));
        break;
      }
      case "payment.changed": {
        // Unknown or voided: nothing to change.
        const p = payments.get(e.data.payment_id);
        if (p !== undefined) {
          payments.set(p.id, {
            ...p,
            receiptStatus: e.data.receipt_status ?? p.receiptStatus,
            note: e.data.note ?? p.note,
          });
        }
        break;
      }
      case "event.voided":
        // Applied before the fold, in voidedIds.
        break;
      default: {
        const unknown: never = e;
        throw new Error(`fold: unknown event ${JSON.stringify(unknown)}`);
      }
    }
  }
  return { state: { clients, blocks, lessons, payments, recent }, origins };
}

function key(e: JournalEvent): EventKey {
  return { at: e.at, dev: e.dev, seq: e.seq };
}
