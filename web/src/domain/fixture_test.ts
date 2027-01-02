// Journal fixtures for the domain tests: events in the order they are
// written, one minute apart, from one device unless said otherwise. Ids are
// canonical UUIDs built from small numbers, so a failing test names them.
import { type CalendarDate, calendarDate } from "./date.brand.ts";
import { hlc, wallOf } from "./hlc.brand.ts";
import type { BlockId, ClientId, DeviceId, EventId, LessonId, PaymentId } from "./ids.brand.ts";
import { blockId, clientId, deviceId, eventId, lessonId, paymentId } from "./ids.brand.ts";
import type {
  ClientStatus,
  JournalEvent,
  NonEmpty,
  PaymentChange,
  PaymentPart,
  ReceiptStatus,
} from "./journal.ts";
import { money } from "./money.brand.ts";
import type { Result } from "./result.ts";
import { type Time, time } from "./time.brand.ts";

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
// 2026-12-01 09:00 UTC: the start of every fixture journal.
export const T0 = Date.UTC(2026, 11, 1, 9, 0);

export function must<T, E>(r: Result<T, E>): T {
  if (!r.ok) {
    throw new Error(`fixture: ${JSON.stringify(r.error)}`);
  }
  return r.value;
}

export function uuid(n: number): string {
  return `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

// Test envelopes name their device by a label; the table turns it into an id.
// dev-a sorts before dev-b as text, as the order tests expect.
const DEVICES: Readonly<Record<string, number>> = { "dev-a": 8001, "dev-b": 8002 };

export function device(label: string): DeviceId {
  const n = DEVICES[label];
  if (n === undefined) {
    throw new Error(`fixture: unknown device ${JSON.stringify(label)}`);
  }
  return must(deviceId(uuid(n)));
}

export const ms = (t: number): Time => must(time(t));
// The UTC date of a moment: T0 is "2026-12-01".
export const day = (t: number): CalendarDate =>
  must(calendarDate(new Date(t).toISOString().slice(0, 10)));
export const client = (n: number): ClientId => must(clientId(uuid(n)));
export const block = (n: number): BlockId => must(blockId(uuid(1000 + n)));
export const lesson = (n: number): LessonId => must(lessonId(uuid(2000 + n)));
export const payment = (n: number): PaymentId => must(paymentId(uuid(3000 + n)));
// The n-th event of a fixture journal.
export const event = (n: number): EventId => must(eventId(uuid(9000 + n)));
// A part of a payment: `lessons` lessons of block `b` (null: of no block).
export const part = (b: number | null, amount: number, lessons: number): PaymentPart => ({
  block_id: b === null ? null : block(b),
  amount: must(money(amount)),
  lessons_count: lessons,
});

type Envelope = { readonly at?: number; readonly dev?: string };
// The moment of the fact: the event's own moment unless a test splits them.
type CompletionEnvelope = Envelope & { readonly occurredAt?: number };
type LessonEnvelope = Envelope & { readonly duration?: number };
type ClientEnvelope = Envelope & { readonly notes?: string };
type BlockEnvelope = Envelope & { readonly price?: number };
type PaymentEnvelope = Envelope & {
  readonly paidAt?: number;
  readonly receipt?: ReceiptStatus;
  readonly note?: string;
};

// journal() collects events; each method returns the id of the event it wrote.
export function journal() {
  const events: JournalEvent[] = [];
  let seq = 0;
  function head(env: Envelope) {
    seq += 1;
    return {
      id: event(seq),
      dev: device(env.dev ?? "dev-a"),
      seq,
      at: must(hlc((env.at ?? T0 + seq * MINUTE) * 1024)),
      actor: "master" as const,
      src: "tap" as const,
    };
  }
  function push(e: JournalEvent): EventId {
    events.push(e);
    return e.id;
  }
  function pay(n: number, c: number, parts: NonEmpty<PaymentPart>, env: PaymentEnvelope = {}) {
    const h = head(env);
    return push({
      ...h,
      type: "payment.recorded",
      data: {
        id: payment(n),
        client_id: client(c),
        parts,
        paid_at: env.paidAt === undefined ? wallOf(h.at) : ms(env.paidAt),
        receipt_status: env.receipt ?? "none",
        note: env.note ?? "",
      },
    });
  }
  return {
    events,
    client: (n: number, alias: string, env: ClientEnvelope = {}) =>
      push({
        ...head(env),
        type: "client.created",
        data: { id: client(n), alias, notes: env.notes ?? "" },
      }),
    clientChanged: (n: number, status: ClientStatus, env: Envelope = {}) =>
      push({ ...head(env), type: "client.changed", data: { client_id: client(n), status } }),
    block: (
      n: number,
      c: number,
      purchased: number,
      // Any moment of the day of purchase (UTC).
      boughtAt: number,
      env: BlockEnvelope = {},
    ) =>
      push({
        ...head(env),
        type: "block.created",
        data: {
          id: block(n),
          client_id: client(c),
          purchased,
          price: must(money(env.price ?? 0)),
          purchased_on: day(boughtAt),
          expires_on: null,
        },
      }),
    lesson: (n: number, c: number, startsAt: number, env: LessonEnvelope = {}) =>
      push({
        ...head(env),
        type: "lesson.created",
        data: {
          id: lesson(n),
          client_id: client(c),
          starts_at: ms(startsAt),
          duration: env.duration ?? 60,
          note: "",
        },
      }),
    completed: (n: number, env: CompletionEnvelope = {}) => {
      const h = head(env);
      return push({
        ...h,
        type: "lesson.completed",
        data: { lesson_id: lesson(n), occurred_at: ms(env.occurredAt ?? wallOf(h.at)) },
      });
    },
    paid: (
      n: number,
      c: number,
      b: number | null,
      lessons: number,
      env: PaymentEnvelope & { readonly amount?: number } = {},
    ) => pay(n, c, [part(b, env.amount ?? 0, lessons)], env),
    // One payment over several blocks.
    paidParts: pay,
    paymentChanged: (n: number, change: PaymentChange, env: Envelope = {}) =>
      push({ ...head(env), type: "payment.changed", data: { payment_id: payment(n), ...change } }),
    voided: (target: EventId, env: Envelope = {}) =>
      push({ ...head(env), type: "event.voided", data: { event_id: target, reason: "mistake" } }),
  };
}
