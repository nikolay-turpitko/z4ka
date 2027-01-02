// Journal events: the only source of data; the state is a fold of the journal.
// Facts are only appended and corrected by event.voided;
// `<entity>.created` creates an entity, `<entity>.changed` edits it.
//
// Only the kinds the first slice writes are here, and each `data` carries the
// complete fields of its kind; the other kinds come with
// the screens that need them. Field names in `data` are
// snake_case: an event is stored as it is, as plain JSON, and read back
// through decodeEvent (event_codec.ts), which refuses a kind or a field it does
// not know. Once the journal is on a device, a new field is optional only.
import type { CalendarDate } from "./date.brand.ts";
import type { Hlc } from "./hlc.brand.ts";
import type { BlockId, ClientId, DeviceId, EventId, LessonId, PaymentId } from "./ids.brand.ts";
import type { Money } from "./money.brand.ts";
import type { Time } from "./time.brand.ts";

// A list with at least one item, checked by the compiler.
export type NonEmpty<T> = readonly [T, ...T[]];

export type Actor = "master" | "client" | "guest";
export type Source = "tap" | "qr" | "file" | "p2p" | "manual_fix";

export type ReceiptStatus = "none" | "pending" | "issued";

// {id, dev, seq, at, actor, src}: the device, its own sequence number and the
// moment order events the same way on every device (eventOrder).
export type Envelope = {
  readonly id: EventId;
  readonly dev: DeviceId;
  readonly seq: number;
  readonly at: Hlc;
  readonly actor: Actor;
  readonly src: Source;
};

export type ClientCreated = Envelope & {
  readonly type: "client.created";
  readonly data: { readonly id: ClientId; readonly alias: string; readonly notes: string };
};

// `archived`: out of the panel and the lists of the forms (archive.ts).
export type ClientStatus = "active" | "archived";

// An edit of a client. The status is all a screen edits so far.
export type ClientChanged = Envelope & {
  readonly type: "client.changed";
  readonly data: { readonly client_id: ClientId; readonly status: ClientStatus };
};

// A block sold: `purchased` lessons, bought on the day `purchased_on` and good
// through the day `expires_on`, if a term is set.
export type BlockCreated = Envelope & {
  readonly type: "block.created";
  readonly data: {
    readonly id: BlockId;
    readonly client_id: ClientId;
    readonly purchased: number;
    readonly price: Money;
    readonly purchased_on: CalendarDate;
    readonly expires_on: CalendarDate | null;
  };
};

// A one-off lesson.
export type LessonCreated = Envelope & {
  readonly type: "lesson.created";
  readonly data: {
    readonly id: LessonId;
    readonly client_id: ClientId;
    readonly starts_at: Time;
    readonly duration: number;
    readonly note: string;
  };
};

// The lesson took place: it charges one lesson of the oldest block (FIFO).
export type LessonCompleted = Envelope & {
  readonly type: "lesson.completed";
  readonly data: { readonly lesson_id: LessonId; readonly occurred_at: Time };
};

// What a payment pays for: `lessons_count` lessons of the block, or of no
// block. The sum and the count are never checked against each other.
export type PaymentPart = {
  readonly block_id: BlockId | null;
  readonly amount: Money;
  readonly lessons_count: number;
};

// One payment of a client, over one block or several: the total is the sum of
// the parts and is not stored.
export type PaymentRecorded = Envelope & {
  readonly type: "payment.recorded";
  readonly data: {
    readonly id: PaymentId;
    readonly client_id: ClientId;
    readonly parts: NonEmpty<PaymentPart>;
    readonly paid_at: Time;
    readonly receipt_status: ReceiptStatus;
    readonly note: string;
  };
};

// At least one of the two: an empty change does not compile.
export type PaymentChange =
  | { readonly receipt_status: ReceiptStatus; readonly note?: string }
  | { readonly receipt_status?: ReceiptStatus; readonly note: string };

// An edit of a payment: only the fields named change. The parts never do: a
// wrong sum or count is voided and recorded anew.
export type PaymentChanged = Envelope & {
  readonly type: "payment.changed";
  readonly data: { readonly payment_id: PaymentId } & PaymentChange;
};

// The fold behaves as if the event `event_id` never happened.
export type EventVoided = Envelope & {
  readonly type: "event.voided";
  readonly data: { readonly event_id: EventId; readonly reason: string };
};

export type JournalEvent =
  | ClientCreated
  | ClientChanged
  | BlockCreated
  | LessonCreated
  | LessonCompleted
  | PaymentRecorded
  | PaymentChanged
  | EventVoided;

// What places an event in the journal: its moment, device and number.
export type EventKey = Pick<Envelope, "at" | "dev" | "seq">;

// One order everywhere: the moment, then the device, then its number.
export function eventOrder(a: EventKey, b: EventKey): number {
  if (a.at !== b.at) {
    return a.at - b.at;
  }
  if (a.dev !== b.dev) {
    return a.dev < b.dev ? -1 : 1;
  }
  return a.seq - b.seq;
}

// The largest moment in the journal, or null for an empty one: the hybrid
// clock of the next event steps past it, so time never goes back.
export function lastAt(events: readonly JournalEvent[]): Hlc | null {
  let last: Hlc | null = null;
  for (const e of events) {
    if (last === null || e.at > last) {
      last = e.at;
    }
  }
  return last;
}
