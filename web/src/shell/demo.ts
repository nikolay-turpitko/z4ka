// DEMO SEED — not the master's data. The journal of the example, written into
// the base when the master picks «Показать на примере» on the empty start
// (src/shell/base.ts). Its events carry a device of their own, so the
// master's clients go next to them without taking their numbers. Nine clients
// under made-up pseudonyms (no personal data), at least one per state of a
// panel row, with lessons around `now` so «Состоялось» has something to mark,
// a one-off lesson and a payment that waits for a receipt.
import { hlc } from "../domain/hlc.brand.ts";
import { blockId, clientId, deviceId, eventId, lessonId, paymentId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import { money } from "../domain/money.brand.ts";
import type { Result } from "../domain/result.ts";
import { type Time, time } from "../domain/time.brand.ts";
import { localDate } from "./local_time.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// 1 500 ₽ per lesson: the demo price, not a rate from the product.
const LESSON_PRICE = 150_000;

function must<T, E>(r: Result<T, E>): T {
  if (!r.ok) {
    throw new Error(`demo seed: ${JSON.stringify(r.error)}`);
  }
  return r.value;
}

// Demo ids: a fixed prefix and a counter, so they never look like real ones.
function demoUuid(n: number): string {
  return `de000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;
}

type Client = {
  readonly alias: string;
  // Lessons bought and paid; null — no block, 1 — a one-off lesson.
  readonly bought: number | null;
  readonly paid: number;
  // The payment still waits for a receipt.
  readonly isReceiptPending?: boolean;
  readonly attended: number;
  // Start of the first attended lesson, relative to now; one a day after it.
  readonly since: number;
  // Planned lessons, relative to now.
  readonly planned: readonly number[];
};

const LONG_AGO = -29 * DAY;

const CLIENTS: readonly Client[] = [
  {
    alias: "Мощный лев",
    bought: 8,
    paid: 2,
    attended: 4,
    since: LONG_AGO,
    planned: [5 * MINUTE, 2 * DAY],
  },
  {
    alias: "Грациозная лань",
    bought: 5,
    paid: 5,
    attended: 5,
    since: LONG_AGO,
    planned: [3 * HOUR],
  },
  {
    alias: "Гибкий как Каа",
    bought: 5,
    paid: 5,
    attended: 3,
    since: LONG_AGO,
    planned: [-HOUR, 2 * DAY],
  },
  { alias: "Быстрая лиса", bought: 10, paid: 10, attended: 9, since: LONG_AGO, planned: [DAY] },
  {
    alias: "Весёлый дельфин",
    bought: 5,
    paid: 0,
    attended: 2,
    since: -3 * DAY,
    planned: [4 * DAY],
  },
  { alias: "Мудрая сова", bought: 8, paid: 8, attended: 3, since: LONG_AGO, planned: [3 * DAY] },
  {
    alias: "Смелый ёж",
    bought: 1,
    paid: 1,
    isReceiptPending: true,
    attended: 1,
    since: -2 * DAY,
    planned: [5 * DAY],
  },
  // A trial lesson, no block yet.
  { alias: "Юркая белка", bought: null, paid: 0, attended: 1, since: -DAY, planned: [] },
  { alias: "Тихий кит", bought: null, paid: 0, attended: 0, since: 0, planned: [] },
];

export function demoJournal(now: Time): readonly JournalEvent[] {
  const events: JournalEvent[] = [];
  let n = 0;
  const start = now - 30 * DAY;
  const at = (t: number): Time => must(time(t));
  // Written a minute apart from a month ago; a mark — an hour after its lesson.
  function head(moment = start + (n + 1) * MINUTE) {
    n += 1;
    return {
      id: must(eventId(demoUuid(n))),
      dev: must(deviceId(demoUuid(0))),
      seq: n,
      at: must(hlc(moment * 1024)),
      actor: "master" as const,
      src: "tap" as const,
    };
  }
  CLIENTS.forEach((c, i) => {
    const client = must(clientId(demoUuid(1000 + i)));
    events.push({
      ...head(),
      type: "client.created",
      data: { id: client, alias: c.alias, notes: "" },
    });
    if (c.bought !== null) {
      const block = must(blockId(demoUuid(2000 + i)));
      events.push({
        ...head(),
        type: "block.created",
        data: {
          id: block,
          client_id: client,
          purchased: c.bought,
          price: must(money(c.bought * LESSON_PRICE)),
          purchased_on: localDate(at(start)),
          expires_on: null,
        },
      });
      if (c.paid > 0) {
        events.push({
          ...head(),
          type: "payment.recorded",
          data: {
            id: must(paymentId(demoUuid(3000 + i))),
            client_id: client,
            parts: [
              {
                block_id: block,
                amount: must(money(c.paid * LESSON_PRICE)),
                lessons_count: c.paid,
              },
            ],
            paid_at: at(start),
            receipt_status: c.isReceiptPending === true ? "pending" : "issued",
            note: "",
          },
        });
      }
    }
    const lessons = [
      ...Array.from({ length: c.attended }, (_, k) => ({
        startsAt: now + c.since + k * DAY,
        held: true,
      })),
      ...c.planned.map((d) => ({ startsAt: now + d, held: false })),
    ];
    for (const l of lessons) {
      const lesson = must(lessonId(demoUuid(10_000 + n)));
      events.push({
        ...head(),
        type: "lesson.created",
        data: {
          id: lesson,
          client_id: client,
          starts_at: at(l.startsAt),
          duration: 60,
          note: "",
        },
      });
      if (l.held) {
        events.push({
          ...head(l.startsAt + HOUR),
          type: "lesson.completed",
          data: { lesson_id: lesson, occurred_at: at(l.startsAt + HOUR) },
        });
      }
    }
  });
  return events;
}
