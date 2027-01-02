// Random journals for the checks that the state by client is the fold of the
// whole journal (src/domain/parts.ts): several clients and devices, moments
// out of order (an import puts events in the middle), voids and voids of
// voids, completions of lessons the journal gets only later or never, a
// lesson created twice (a series on two devices), payments with parts of
// another client's block. A seed gives the same journal every time.
import { DAY, journal, MINUTE, must, T0, uuid } from "./fixture_test.ts";
import type { State } from "./fold.ts";
import { type EventId, eventId } from "./ids.brand.ts";
import type { JournalEvent } from "./journal.ts";

// A small linear congruential generator: enough for test data.
export function random(seed: number): () => number {
  let x = seed % 2147483647;
  if (x <= 0) {
    x += 2147483646;
  }
  return () => {
    x = (x * 16807) % 2147483647;
    return (x - 1) / 2147483646;
  };
}

export function randomJournal(seed: number, size: number): readonly JournalEvent[] {
  const r = random(seed);
  const below = (n: number): number => Math.floor(r() * n);
  const pick = <T>(xs: readonly T[]): T | undefined => xs[below(xs.length)];
  const j = journal();
  const clients: number[] = [];
  const blocks: { readonly n: number; readonly c: number }[] = [];
  const lessons: { readonly n: number; readonly c: number }[] = [];
  const payments: number[] = [];
  const ids: EventId[] = [];
  const env = () => ({ at: T0 + below(400) * MINUTE, dev: r() < 0.3 ? "dev-b" : "dev-a" });
  for (let i = 0; i < size; i += 1) {
    const k = r();
    const c = pick(clients);
    if (c !== undefined && k < 0.03) {
      ids.push(j.clientChanged(c, r() < 0.6 ? "archived" : "active", env()));
    } else if (c === undefined || k < 0.1) {
      const n = clients.length + 1;
      ids.push(j.client(n, `client ${n}`, env()));
      clients.push(n);
    } else if (k < 0.22) {
      const n = blocks.length + 1;
      ids.push(j.block(n, c, 1 + below(5), T0 + below(10) * DAY, { ...env(), price: below(9000) }));
      blocks.push({ n, c });
    } else if (k < 0.42) {
      const again = r() < 0.1 ? lessons.find((l) => l.c === c) : undefined;
      const n = again?.n ?? lessons.length + 1;
      ids.push(j.lesson(n, c, T0 + below(20) * DAY, env()));
      lessons.push({ n, c });
    } else if (k < 0.62) {
      // Now and then a lesson the journal never gets.
      ids.push(j.completed(r() < 0.08 ? 900 : (pick(lessons)?.n ?? 900), env()));
    } else if (k < 0.76) {
      const n = payments.length + 1;
      const own = blocks.filter((b) => b.c === c);
      const b = r() < 0.1 ? pick(blocks) : r() < 0.8 ? pick(own) : undefined;
      ids.push(j.paid(n, c, b?.n ?? null, below(4), { ...env(), amount: below(5000) }));
      payments.push(n);
    } else if (k < 0.84) {
      const n = r() < 0.1 ? 800 : (pick(payments) ?? 800);
      ids.push(j.paymentChanged(n, { receipt_status: "issued" }, env()));
    } else {
      const target = r() < 0.08 ? must(eventId(uuid(7777))) : (pick(ids) ?? ids[0]);
      if (target !== undefined) {
        ids.push(j.voided(target, env()));
      }
    }
  }
  return j.events;
}

// The events in a random order of arrival, cut into batches of one to four.
export function randomBatches(
  events: readonly JournalEvent[],
  seed: number,
): readonly (readonly JournalEvent[])[] {
  const r = random(seed);
  const order = [...events];
  for (let i = order.length - 1; i > 0; i -= 1) {
    const k = Math.floor(r() * (i + 1));
    const a = order[i];
    const b = order[k];
    if (a !== undefined && b !== undefined) {
      order[i] = b;
      order[k] = a;
    }
  }
  const out: JournalEvent[][] = [];
  for (let i = 0; i < order.length; ) {
    const n = 1 + Math.floor(r() * 4);
    out.push(order.slice(i, i + n));
    i += n;
  }
  return out;
}

// The maps as lists, so the order counts; `recent` is looked up by client
// only, so its order does not.
export function listed(s: State): unknown {
  return {
    clients: [...s.clients.entries()],
    blocks: [...s.blocks.entries()],
    lessons: [...s.lessons.entries()],
    payments: [...s.payments.entries()],
    recent: [...s.recent.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  };
}
