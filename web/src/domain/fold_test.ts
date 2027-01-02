// The fold journal → state: FIFO charging, payments and voiding.
import { assertEquals, assertThrows } from "../testing/assert.ts";
import { decodeEvent } from "./event_codec.ts";
import {
  block,
  client,
  DAY,
  day,
  HOUR,
  journal,
  lesson,
  MINUTE,
  ms,
  part,
  payment,
  T0,
} from "./fixture_test.ts";
import { type BlockState, fold, type PaymentState, type State } from "./fold.ts";
import { eventOrder } from "./journal.ts";

function blockOf(s: State, n: number): BlockState | undefined {
  return s.blocks.get(block(n));
}

// [attended, paid] of a block, or null when the block is not in the state.
function counters(s: State, n: number): readonly [number, number] | null {
  const b = blockOf(s, n);
  return b === undefined ? null : [b.attended, b.paid];
}

function lessonOf(s: State, n: number) {
  const l = s.lessons.get(lesson(n));
  return l === undefined ? null : { status: l.status, block: l.block };
}

Deno.test("fold: payments add up in money apart from the lessons they cover", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.paid(1, 1, 1, 3, { amount: 300_000 });
  j.paid(2, 1, 1, 1, { amount: 250_000 });
  const b = blockOf(fold(j.events), 1);
  assertEquals(b?.paid, 4);
  assertEquals(b?.paidAmount, 550_000);
  assertEquals(b?.price, 750_000);
});

Deno.test("fold: a completion is dated by occurred_at, not by the event's moment", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1, { at: T0 + 2 * DAY, occurredAt: T0 + DAY });
  const s = fold(j.events);
  assertEquals(s.lessons.get(lesson(1))?.completedAt, ms(T0 + DAY));
});

Deno.test("fold: a lesson keeps its duration", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 + DAY, { duration: 45 });
  j.lesson(2, 1, T0 + 2 * DAY);
  const s = fold(j.events);
  assertEquals(s.lessons.get(lesson(1))?.duration, 45);
  assertEquals(s.lessons.get(lesson(2))?.duration, 60);
});

Deno.test("fold: a created client is in the state with its alias", () => {
  const j = journal();
  j.client(1, "Мощный лев");
  const s = fold(j.events);
  assertEquals(s.clients.get(client(1)), {
    id: client(1),
    alias: "Мощный лев",
    notes: "",
    status: "active",
  });
});

Deno.test("fold: client notes are kept as they are", () => {
  const j = journal();
  j.client(1, "Лань", { notes: " через Марину\n" });
  j.client(2, "Лев");
  const s = fold(j.events);
  assertEquals(s.clients.get(client(1))?.notes, " через Марину\n");
  assertEquals(s.clients.get(client(2))?.notes, "");
});

Deno.test("fold: a sold block starts with nothing attended and nothing paid", () => {
  const j = journal();
  j.client(1, "Лань");
  const sold = j.block(1, 1, 5, T0, { price: 750_000 });
  const s = fold(j.events);
  assertEquals(blockOf(s, 1), {
    id: block(1),
    event: sold,
    client: client(1),
    purchased: 5,
    purchasedOn: day(T0),
    attended: 0,
    paid: 0,
    price: 750_000,
    paidAmount: 0,
  });
});

Deno.test("fold: a completed lesson charges one lesson of the block", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 1, T0 + 2 * DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(lessonOf(s, 1), { status: "completed", block: block(1) });
  assertEquals(lessonOf(s, 2), { status: "planned", block: null });
});

Deno.test("fold: the oldest block by purchase date is charged first", () => {
  const j = journal();
  j.client(1, "Лань");
  // Written first, bought later.
  j.block(2, 1, 5, T0 + DAY);
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + 2 * DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(counters(s, 2), [0, 0]);
});

Deno.test("fold: blocks bought on one day are taken in the order written, not by id", () => {
  const j = journal();
  j.client(1, "Лань");
  // Written later in the day than the other, by the clock of its purchase.
  j.block(2, 1, 5, T0 + HOUR);
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(counters(s, 2), [1, 0]);
  assertEquals(counters(s, 1), [0, 0]);
});

Deno.test("fold: blocks bought on one day, the lower id written first", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(counters(s, 2), [0, 0]);
});

Deno.test("fold: the order written is the journal's, not the array's", () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 });
  j.block(1, 1, 5, T0, { at: T0 + 2 * MINUTE });
  j.block(2, 1, 5, T0, { at: T0 + MINUTE });
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(counters(s, 2), [1, 0]);
  assertEquals(counters(s, 1), [0, 0]);
});

Deno.test("fold: an exhausted block passes the charge to the next one", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 1, T0);
  j.block(2, 1, 5, T0 + DAY);
  j.lesson(1, 1, T0 + 2 * DAY);
  j.lesson(2, 1, T0 + 3 * DAY);
  j.completed(1);
  j.completed(2);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(counters(s, 2), [1, 0]);
  assertEquals(lessonOf(s, 2), { status: "completed", block: block(2) });
});

Deno.test("fold: only the client's own blocks are charged", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.block(1, 2, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [0, 0]);
  assertEquals(lessonOf(s, 1), { status: "completed", block: null });
});

Deno.test("fold: a lesson completed twice is charged once", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  j.completed(1, { dev: "dev-b" });
  assertEquals(counters(fold(j.events), 1), [1, 0]);
});

Deno.test("fold: completing an unknown lesson changes nothing", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.completed(7);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [0, 0]);
  assertEquals(s.lessons.size, 0);
});

Deno.test("fold: a payment adds its lessons to the block", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 3);
  j.paid(2, 1, 1, 2);
  assertEquals(counters(fold(j.events), 1), [0, 5]);
});

Deno.test("fold: money and lessons grow independently", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.paid(1, 1, 1, 0, { amount: 100_000 });
  j.paid(2, 1, 1, 5, { amount: 0 });
  const b = blockOf(fold(j.events), 1);
  assertEquals(b?.paid, 5);
  assertEquals(b?.paidAmount, 100_000);
});

Deno.test("fold: an overpayment is not cut to the block price", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.paid(1, 1, 1, 5, { amount: 800_000 });
  const b = blockOf(fold(j.events), 1);
  assertEquals(b?.price, 750_000);
  assertEquals(b?.paidAmount, 800_000);
});

Deno.test("fold: a payment only changes its own block", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.block(2, 1, 5, T0 + DAY, { price: 500_000 });
  j.paid(1, 1, 2, 5, { amount: 500_000 });
  const s = fold(j.events);
  assertEquals(blockOf(s, 1)?.paidAmount, 0);
  assertEquals(blockOf(s, 2)?.paidAmount, 500_000);
});

Deno.test("fold: a payment without a block or for an unknown block changes no block", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, null, 3, { amount: 100_000 });
  j.paid(2, 1, 9, 3, { amount: 100_000 });
  const s = fold(j.events);
  assertEquals(counters(s, 1), [0, 0]);
  assertEquals(blockOf(s, 1)?.paidAmount, 0);
  assertEquals(s.blocks.size, 1);
});

// A payment in the state, the fields a change may touch.
function receiptAndNote(s: State, n: number): readonly [string, string] | null {
  const p = s.payments.get(payment(n));
  return p === undefined ? null : [p.receiptStatus, p.note];
}

Deno.test("fold: a payment is in the state with its parts and their total", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0);
  const parts = [part(1, 300_000, 2), part(2, 450_000, 3), part(null, 100_000, 1)] as const;
  const paid = j.paidParts(1, 1, parts, {
    paidAt: T0 + HOUR,
    receipt: "pending",
    note: "за двоих",
  });
  const s = fold(j.events);
  const expected: PaymentState = {
    id: payment(1),
    event: paid,
    client: client(1),
    total: part(null, 850_000, 0).amount,
    parts,
    paidAt: ms(T0 + HOUR),
    receiptStatus: "pending",
    note: "за двоих",
  };
  assertEquals([...s.payments.entries()], [[payment(1), expected]]);
});

Deno.test("fold: each part pays its own block, a part without a block pays none", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0);
  // Two parts of one block add up.
  j.paidParts(1, 1, [
    part(1, 300_000, 2),
    part(null, 100_000, 1),
    part(2, 450_000, 3),
    part(1, 50_000, 1),
  ]);
  const s = fold(j.events);
  assertEquals([counters(s, 1), blockOf(s, 1)?.paidAmount], [[0, 3], 350_000]);
  assertEquals([counters(s, 2), blockOf(s, 2)?.paidAmount], [[0, 3], 450_000]);
});

Deno.test("fold: one void takes a payment back from all its blocks", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0);
  j.voided(j.paidParts(1, 1, [part(1, 300_000, 2), part(2, 450_000, 3)]));
  const s = fold(j.events);
  assertEquals([counters(s, 1), blockOf(s, 1)?.paidAmount], [[0, 0], 0]);
  assertEquals([counters(s, 2), blockOf(s, 2)?.paidAmount], [[0, 0], 0]);
  assertEquals(s.payments.size, 0);
});

Deno.test("fold: a payment total beyond the money range is a program error", () => {
  const max = 9_007_199_254_740_991;
  const j = journal();
  j.client(1, "Лань");
  j.paidParts(1, 1, [part(null, max, 1), part(null, 1, 1)]);
  assertThrows(() => fold(j.events));
});

Deno.test("fold: a payment recorded again under a known id is ignored, the first wins", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 2, { amount: 300_000 });
  j.paid(1, 1, 1, 4, { amount: 600_000, note: "again", dev: "dev-b" });
  const s = fold(j.events);
  assertEquals([counters(s, 1), blockOf(s, 1)?.paidAmount], [[0, 2], 300_000]);
  assertEquals([s.payments.get(payment(1))?.total, receiptAndNote(s, 1)], [300_000, ["none", ""]]);
});

Deno.test("fold: a payment change touches only the fields it names", () => {
  const j = journal();
  j.client(1, "Лань");
  for (const n of [1, 2, 3]) {
    j.paid(n, 1, null, 1, { receipt: "pending", note: "первая" });
  }
  j.paymentChanged(1, { receipt_status: "issued" });
  j.paymentChanged(2, { note: "" });
  j.paymentChanged(3, { receipt_status: "none", note: "вторая" });
  const s = fold(j.events);
  assertEquals(receiptAndNote(s, 1), ["issued", "первая"]);
  assertEquals(receiptAndNote(s, 2), ["pending", ""]);
  assertEquals(receiptAndNote(s, 3), ["none", "вторая"]);
  assertEquals(s.payments.get(payment(1))?.parts, [part(null, 0, 1)]);
});

Deno.test("fold: the last payment change in journal order wins, field by field", () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 });
  j.paid(1, 1, null, 1, { at: T0 + MINUTE, receipt: "none", note: "a" });
  // Listed in the array in another order than their moments.
  j.paymentChanged(1, { receipt_status: "issued" }, { at: T0 + 5 * MINUTE, dev: "dev-b" });
  j.paymentChanged(1, { receipt_status: "pending", note: "c" }, { at: T0 + 4 * MINUTE });
  j.paymentChanged(1, { note: "b" }, { at: T0 + 3 * MINUTE, dev: "dev-b" });
  assertEquals(receiptAndNote(fold(j.events), 1), ["issued", "c"]);
});

Deno.test("fold: a change of an unknown, a later or a voided payment is ignored", () => {
  const j = journal();
  j.client(1, "Лань");
  j.paymentChanged(1, { receipt_status: "issued" });
  j.paid(1, 1, null, 1, { receipt: "pending" });
  const gone = j.paid(2, 1, null, 1, { receipt: "pending" });
  j.paymentChanged(2, { receipt_status: "issued" });
  const firstVoid = j.voided(gone);
  j.paymentChanged(3, { note: "?" });
  const s = fold(j.events);
  assertEquals([...s.payments.keys()], [payment(1)]);
  assertEquals(receiptAndNote(s, 1), ["pending", ""]);
  // The void is voided: the payment is back, with its change.
  j.voided(firstVoid);
  assertEquals(receiptAndNote(fold(j.events), 2), ["issued", ""]);
});

Deno.test("fold: a change cannot be voided, only changed again", () => {
  const j = journal();
  j.client(1, "Лань");
  j.paid(1, 1, null, 1, { receipt: "pending" });
  j.voided(j.paymentChanged(1, { receipt_status: "issued" }));
  assertEquals(receiptAndNote(fold(j.events), 1), ["issued", ""]);
  j.paymentChanged(1, { receipt_status: "pending" });
  assertEquals(receiptAndNote(fold(j.events), 1), ["pending", ""]);
});

Deno.test("fold: a completed lesson changes neither price nor money", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.paid(1, 1, 1, 5, { amount: 750_000 });
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  const b = blockOf(fold(j.events), 1);
  assertEquals(b?.price, 750_000);
  assertEquals(b?.paidAmount, 750_000);
});

Deno.test("fold: payment sums beyond the money range are a program error", () => {
  const max = 9_007_199_254_740_991;
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: max });
  j.paid(1, 1, 1, 5, { amount: max });
  j.paid(2, 1, 1, 0, { amount: 0 });
  assertEquals(blockOf(fold(j.events), 1)?.paidAmount, max);
  j.paid(3, 1, 1, 0, { amount: 1 });
  assertThrows(() => fold(j.events));
});

Deno.test("fold: payments the boundary takes add up to safe counters", () => {
  const taken: number[] = [];
  for (const [amount, lessons] of [
    [100_000_000_000, 1000],
    [Number.MAX_SAFE_INTEGER, 1],
    [1, Number.MAX_SAFE_INTEGER],
  ] as const) {
    const j = journal();
    j.client(1, "Лань");
    j.block(1, 1, 5, T0);
    j.paid(1, 1, 1, lessons, { amount });
    j.paid(2, 1, 1, lessons, { amount });
    if (!j.events.every((e) => decodeEvent(e).ok)) {
      continue;
    }
    taken.push(lessons);
    const b = blockOf(fold(j.events), 1);
    assertEquals([b?.paid, b?.paidAmount], [2 * lessons, 2 * amount]);
    assertEquals([b?.paid, b?.paidAmount].every(Number.isSafeInteger), true);
  }
  assertEquals(taken, [1000]);
});

Deno.test("fold: a voided completion is as if it never happened", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.voided(j.completed(1));
  const s = fold(j.events);
  assertEquals(counters(s, 1), [0, 0]);
  assertEquals(lessonOf(s, 1), { status: "planned", block: null });
});

Deno.test("fold: a lesson knows the completion in force, the one a void would name", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  assertEquals(fold(j.events).lessons.get(lesson(1))?.completion, null, "planned");
  const first = j.completed(1);
  // A second mark of the same lesson (another device) charges nothing.
  const second = j.completed(1, { dev: "dev-b" });
  assertEquals(fold(j.events).lessons.get(lesson(1))?.completion, first);
  j.voided(first);
  // The first is gone: the second mark is the one in force now.
  const s = fold(j.events);
  assertEquals(s.lessons.get(lesson(1))?.completion, second);
  assertEquals(counters(s, 1), [1, 0]);
});

Deno.test("fold: voiding an earlier completion moves the later charge back by FIFO", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 1, T0);
  j.block(2, 1, 5, T0 + DAY);
  j.lesson(1, 1, T0 + 2 * DAY);
  j.lesson(2, 1, T0 + 3 * DAY);
  const first = j.completed(1);
  j.completed(2);
  j.voided(first);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(counters(s, 2), [0, 0]);
  assertEquals(lessonOf(s, 2), { status: "completed", block: block(1) });
});

Deno.test("fold: a voided block is gone and the charge goes to the next block", () => {
  const j = journal();
  j.client(1, "Лань");
  const sold = j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0 + DAY);
  j.lesson(1, 1, T0 + 2 * DAY);
  j.completed(1);
  j.voided(sold);
  const s = fold(j.events);
  assertEquals(counters(s, 1), null);
  assertEquals(counters(s, 2), [1, 0]);
});

Deno.test("fold: a voided payment pays nothing", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  const first = j.paid(1, 1, 1, 3, { amount: 300_000 });
  j.paid(2, 1, 1, 1, { amount: 200_000 });
  j.voided(first);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [0, 1]);
  assertEquals(blockOf(s, 1)?.paidAmount, 200_000);
});

Deno.test("fold: a voided client and a voided lesson are gone", () => {
  const j = journal();
  j.voided(j.client(1, "Лань"));
  j.client(2, "Лев");
  j.voided(j.lesson(1, 2, T0 + DAY));
  const s = fold(j.events);
  assertEquals([...s.clients.keys()], [client(2)]);
  assertEquals(s.lessons.size, 0);
});

Deno.test("fold: voiding a void restores its target, voiding that voids it again", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  const v = j.voided(j.completed(1));
  const unvoid = j.voided(v);
  assertEquals(counters(fold(j.events), 1), [1, 0]);
  j.voided(unvoid);
  assertEquals(counters(fold(j.events), 1), [0, 0]);
});

Deno.test("fold: a target stays voided while one of its voids holds", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  const done = j.completed(1);
  const first = j.voided(done);
  j.voided(done, { dev: "dev-b" });
  j.voided(first);
  assertEquals(counters(fold(j.events), 1), [0, 0]);
});

Deno.test("fold: a void that names itself voids nothing else and ends", () => {
  const j = journal();
  j.client(1, "Лань");
  const head = j.events.length;
  const self = j.voided(j.client(2, "Лев"));
  const e = j.events[head + 1];
  if (e === undefined || e.type !== "event.voided") {
    throw new Error("fixture");
  }
  j.events[head + 1] = { ...e, data: { ...e.data, event_id: self } };
  assertEquals([...fold(j.events).clients.keys()], [client(1), client(2)]);
});

Deno.test("fold: a void written before its target can itself be voided", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  const v = j.voided(j.completed(1, { at: T0 + HOUR }), { at: T0 + 30 * MINUTE });
  j.voided(v, { at: T0 + 2 * HOUR });
  assertEquals(counters(fold(j.events), 1), [1, 0]);
});

Deno.test("fold: a void written before its target still voids it", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  const v = j.voided(j.completed(1, { at: T0 + HOUR }), { at: T0 + 30 * MINUTE });
  assertEquals(typeof v, "string");
  assertEquals(counters(fold(j.events), 1), [0, 0]);
});

Deno.test("fold: events are folded in journal order, not in array order", () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 });
  // The completion is listed first but happened after the lesson and block.
  j.completed(1, { at: T0 + 3 * MINUTE });
  j.lesson(1, 1, T0 + DAY, { at: T0 + 2 * MINUTE });
  j.block(1, 1, 5, T0, { at: T0 + MINUTE });
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
});

Deno.test("fold: a block sold after a trial lesson takes that lesson first", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  j.block(1, 1, 5, T0, { price: 500_000 });
  j.paid(1, 1, 1, 5);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 5]);
  assertEquals(blockOf(s, 1)?.price, 500_000);
  assertEquals(blockOf(s, 1)?.paidAmount, 0);
  assertEquals(lessonOf(s, 1), { status: "completed", block: block(1) });
});

Deno.test("fold: a completion beyond the last block stays uncharged", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 1, T0);
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 1, T0 + 2 * DAY);
  j.completed(1);
  j.completed(2);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(lessonOf(s, 2), { status: "completed", block: null });
});

Deno.test("fold: a later block takes uncharged completions in completion order, up to its size", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 1, T0 + 2 * DAY);
  j.lesson(3, 1, T0 + 3 * DAY);
  j.lesson(4, 2, T0 + DAY);
  // Lesson 2 is marked first, though it starts later.
  j.completed(2);
  j.completed(4);
  j.completed(1);
  j.completed(3);
  j.block(1, 1, 2, T0);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [2, 0]);
  assertEquals(lessonOf(s, 2), { status: "completed", block: block(1) });
  assertEquals(lessonOf(s, 1), { status: "completed", block: block(1) });
  assertEquals(lessonOf(s, 3), { status: "completed", block: null });
  assertEquals(lessonOf(s, 4), { status: "completed", block: null });
});

Deno.test("fold: two blocks sold later take the uncharged completions one after the other", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 1, T0 + 2 * DAY);
  j.completed(1);
  j.completed(2);
  j.block(1, 1, 1, T0);
  j.block(2, 1, 5, T0);
  const s = fold(j.events);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(counters(s, 2), [1, 0]);
  assertEquals(lessonOf(s, 2), { status: "completed", block: block(2) });
});

Deno.test("fold: the moment of a completion is the moment of its event", () => {
  const j = journal();
  j.client(1, "Лань");
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 1, T0 + 2 * DAY);
  j.completed(1, { at: T0 + 3 * DAY });
  const s = fold(j.events);
  assertEquals(s.lessons.get(lesson(1))?.completedAt, ms(T0 + 3 * DAY));
  assertEquals(s.lessons.get(lesson(2))?.completedAt, null);
});

Deno.test("fold: a repeated creation of a known id is ignored, the first wins", () => {
  const j = journal();
  j.client(1, "Лань", { notes: "первые" });
  j.client(1, "Лев", { notes: "вторые", dev: "dev-b" });
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  // The same series lesson and the same block written again by another device.
  j.lesson(1, 1, T0 + 2 * DAY, { dev: "dev-b" });
  j.block(1, 1, 8, T0 + DAY, { price: 999_000, dev: "dev-b" });
  const s = fold(j.events);
  assertEquals(s.clients.get(client(1))?.alias, "Лань");
  assertEquals(s.clients.get(client(1))?.notes, "первые");
  assertEquals(blockOf(s, 1)?.purchased, 5);
  assertEquals(blockOf(s, 1)?.price, 750_000);
  assertEquals(counters(s, 1), [1, 0]);
  assertEquals(lessonOf(s, 1), { status: "completed", block: block(1) });
  assertEquals(s.lessons.get(lesson(1))?.startsAt, ms(T0 + DAY));
});

Deno.test("fold: the input journal is not changed", () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 + HOUR });
  j.client(2, "Лев", { at: T0 });
  const before = j.events.map((e) => e.id);
  fold(j.events);
  assertEquals(
    j.events.map((e) => e.id),
    before,
  );
});

Deno.test("eventOrder: moment, then device, then number", () => {
  const j = journal();
  const late = j.client(1, "a", { at: T0 + MINUTE, dev: "dev-a" });
  const devB = j.client(2, "b", { at: T0, dev: "dev-b" });
  const devA2 = j.client(3, "c", { at: T0, dev: "dev-a" });
  const third = j.events[2];
  if (third === undefined) {
    throw new Error("fixture");
  }
  // The same device and moment as the third event, one number earlier.
  const devA1 = { ...third, seq: 0 };
  const all = [...j.events, devA1].sort(eventOrder).map((e) => `${e.id}/${e.seq}`);
  assertEquals(all, [`${devA2}/0`, `${devA2}/3`, `${devB}/2`, `${late}/1`]);
});

Deno.test("fold: a client goes to the archive and back, all else of it stays", () => {
  const j = journal();
  j.client(1, "Лань", { notes: "через Марину" });
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  const before = fold(j.events);
  j.clientChanged(1, "archived");
  const archived = fold(j.events);
  assertEquals(archived.clients.get(client(1)), {
    id: client(1),
    alias: "Лань",
    notes: "через Марину",
    status: "archived",
  });
  assertEquals([...archived.blocks], [...before.blocks]);
  assertEquals([...archived.lessons], [...before.lessons]);
  j.clientChanged(1, "active");
  assertEquals([...fold(j.events).clients], [...before.clients]);
});

Deno.test("fold: the last status in journal order wins, whatever order the events came in", () => {
  const j = journal();
  j.client(1, "Лань");
  j.clientChanged(1, "active", { at: T0 + 3 * DAY, dev: "dev-b" });
  j.clientChanged(1, "archived", { at: T0 + 2 * DAY });
  assertEquals(fold(j.events).clients.get(client(1))?.status, "active");
});

Deno.test("fold: a status of an unknown or a voided client changes nothing", () => {
  const j = journal();
  const made = j.client(1, "Лань");
  j.clientChanged(1, "archived");
  j.clientChanged(2, "archived");
  j.voided(made);
  assertEquals(fold(j.events).clients.size, 0);
});

Deno.test("fold: a status cannot be voided, only changed again", () => {
  const j = journal();
  j.client(1, "Лань");
  j.voided(j.clientChanged(1, "archived"));
  assertEquals(fold(j.events).clients.get(client(1))?.status, "archived");
});
