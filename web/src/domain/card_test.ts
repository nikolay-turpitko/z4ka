// The client card from the folded state: the
// panel's summary of the client, current and past blocks, the lessons to
// come and the started ones, each with the completion a void would name.
import { assertEquals } from "../testing/assert.ts";
import { type ClientCard, canRemove, clientCard } from "./card.ts";
import {
  block,
  client,
  DAY,
  HOUR,
  journal,
  lesson,
  ms,
  part,
  payment,
  T0,
} from "./fixture_test.ts";
import { fold } from "./fold.ts";
import { pendingReceipts } from "./payment.ts";

const NOW = T0 + 10 * DAY;

function cardOf(events: Parameters<typeof fold>[0], c = 1, now = NOW): ClientCard {
  const card = clientCard(fold(events), client(c), ms(now));
  if (card === null) {
    throw new Error(`no card of client ${c}`);
  }
  return card;
}

Deno.test("card: an unknown client has no card", () => {
  const j = journal();
  j.client(1, "Лань");
  assertEquals(clientCard(fold(j.events), client(2), ms(NOW)), null);
});

Deno.test("card: the summary is the panel row of the client, the notes are the client's", () => {
  const j = journal();
  j.client(1, "Лань", { notes: "Колено" });
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 5);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  j.client(2, "Кит");
  const card = cardOf(j.events);
  assertEquals([card.row.client, card.row.alias, card.row.remaining], [client(1), "Лань", 4]);
  assertEquals(card.notes, "Колено");
});

Deno.test("card: blocks in use or owed are current, oldest first; used up and paid are past, newest first", () => {
  const j = journal();
  j.client(1, "Лань");
  // Used up and paid: past.
  j.block(1, 1, 1, T0);
  j.paid(1, 1, 1, 1);
  // Used up, one lesson not paid: current, it is owed.
  j.block(2, 1, 2, T0 + DAY);
  j.paid(2, 1, 2, 1);
  // Used up and paid, bought later: past, first of the past.
  j.block(3, 1, 1, T0 + 2 * DAY);
  j.paid(3, 1, 3, 1);
  // Lessons left: current.
  j.block(4, 1, 5, T0 + 3 * DAY);
  for (let n = 1; n <= 5; n++) {
    j.lesson(n, 1, T0 + (3 + n) * DAY);
    j.completed(n);
  }
  // Another client's block is not here.
  j.client(2, "Кит");
  j.block(5, 2, 5, T0);
  const card = cardOf(j.events);
  assertEquals(
    card.blocks.map((b) => b.id),
    [block(2), block(4)],
  );
  assertEquals(
    card.pastBlocks.map((b) => b.id),
    [block(3), block(1)],
  );
});

Deno.test("card: the lessons to come are those not started, the nearest first, at most three", () => {
  const j = journal();
  j.client(1, "Лань");
  // Started this moment: not to come.
  j.lesson(1, 1, NOW);
  // Starts within the half hour, marked ahead: stays to come.
  j.lesson(2, 1, NOW + HOUR / 3);
  const ahead = j.completed(2);
  j.lesson(3, 1, NOW + 3 * DAY);
  j.lesson(4, 1, NOW + DAY);
  j.lesson(5, 1, NOW + 2 * DAY);
  j.lesson(6, 1, NOW + 4 * DAY);
  j.lesson(7, 1, NOW + 5 * DAY);
  j.client(2, "Кит");
  j.lesson(9, 2, NOW + HOUR);
  const card = cardOf(j.events);
  assertEquals(
    card.upcoming.map((l) => [l.id, l.startsAt, l.canHold, l.completion]),
    [
      [lesson(2), ms(NOW + HOUR / 3), false, ahead],
      [lesson(4), ms(NOW + DAY), false, null],
      [lesson(5), ms(NOW + 2 * DAY), false, null],
    ],
  );
});

Deno.test("card: the history is every started lesson, held or not, the latest first", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 1, T0 + 2 * DAY);
  const second = j.completed(2, { occurredAt: T0 + 2 * DAY });
  const first = j.completed(1, { occurredAt: T0 + DAY });
  j.lesson(3, 1, NOW + DAY);
  // Never marked, a week ago and just now: they can be marked.
  j.lesson(4, 1, NOW - 7 * DAY);
  j.lesson(5, 1, NOW);
  const card = cardOf(j.events);
  assertEquals(
    card.history.map((l) => [l.id, l.startsAt, l.canHold, l.completion]),
    [
      [lesson(5), ms(NOW), true, null],
      [lesson(4), ms(NOW - 7 * DAY), true, null],
      [lesson(2), ms(T0 + 2 * DAY), false, second],
      [lesson(1), ms(T0 + DAY), false, first],
    ],
  );
});

Deno.test("card: a voided mark gives the lesson back to the block and leaves it in its place", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 5);
  j.lesson(1, 1, NOW - HOUR);
  j.lesson(2, 1, T0 + DAY);
  j.completed(2);
  j.completed(1);
  const before = cardOf(j.events);
  assertEquals(before.row.remaining, 3);
  const mark = before.history.find((l) => l.id === lesson(1))?.completion;
  if (mark === undefined || mark === null) {
    throw new Error("lesson 1 is not held");
  }
  j.voided(mark);
  const after = cardOf(j.events);
  assertEquals(after.row.remaining, 4, "the lesson is back in the block");
  assertEquals(after.blocks[0]?.attended, 1);
  assertEquals(
    after.history.map((l) => [l.id, l.completion !== null]),
    [
      [lesson(1), false],
      [lesson(2), true],
    ],
  );
  assertEquals(after.row.toHold, lesson(1), "it can be marked again");
  assertEquals(after.upcoming, []);
});

Deno.test("card: the payments are the client's, the latest paid first, each with the event a void names", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0);
  const later = j.paid(1, 1, 1, 1, { amount: 100_000, paidAt: T0 + 2 * DAY, receipt: "issued" });
  const parts = [part(1, 300_000, 2), part(2, 450_000, 3)] as const;
  const earlier = j.paidParts(2, 1, parts, { paidAt: T0 + DAY, receipt: "pending" });
  const gone = j.paid(3, 1, 1, 1, { paidAt: T0 + 3 * DAY });
  j.voided(gone);
  j.client(2, "Кит");
  j.paid(4, 2, null, 1);
  assertEquals(
    cardOf(j.events).payments.map((p) => [p.id, p.event, p.total, p.lessons, p.receiptStatus]),
    [
      [payment(1), later, 100_000, 1, "issued"],
      [payment(2), earlier, 750_000, 5, "pending"],
    ],
  );
});

Deno.test("card: voiding a payment gives back the debt and the lessons left as they were before it", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0, { price: 500_000 });
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  const before = cardOf(j.events);
  const paid = j.paid(1, 1, 1, 5, { amount: 500_000, receipt: "pending" });
  assertEquals(pendingReceipts(fold(j.events)).length, 1);
  assertEquals(cardOf(j.events).row.debt, 0);
  j.voided(paid);
  const after = cardOf(j.events);
  assertEquals([after.row, after.blocks, after.payments], [before.row, before.blocks, []]);
  assertEquals(pendingReceipts(fold(j.events)).length, 0);
});

Deno.test("card: a block may be removed while no lesson was taken from it and nothing is paid for it", () => {
  const j = journal();
  j.client(1, "Лань");
  const can = () => cardOf(j.events).blocks.map(canRemove);
  const sold = j.block(1, 1, 5, T0, { price: 500_000 });
  assertEquals(can(), [true]);
  const money = j.paid(1, 1, 1, 0, { amount: 100_000 });
  assertEquals(can(), [false], "money alone");
  j.voided(money);
  const lessons = j.paid(2, 1, 1, 5);
  assertEquals(can(), [false], "lessons for nothing");
  j.voided(lessons);
  assertEquals(can(), [true]);
  j.lesson(1, 1, T0 + DAY);
  const mark = j.completed(1);
  assertEquals(can(), [false], "a lesson taken");
  j.voided(mark);
  assertEquals(cardOf(j.events).blocks[0]?.event, sold);
  j.voided(sold);
  assertEquals(cardOf(j.events).blocks, []);
});

Deno.test("card: planned counts all the lessons to come, prepaid the lessons paid and not taken", () => {
  const j = journal();
  j.client(1, "Лань");
  // Paid 4, taken 2: two are prepaid. A block paid less than taken adds nothing.
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 4);
  for (let n = 1; n <= 2; n++) {
    j.lesson(n, 1, T0 + n * DAY);
    j.completed(n);
  }
  for (let n = 3; n <= 7; n++) {
    j.lesson(n, 1, NOW + n * DAY);
  }
  const card = cardOf(j.events);
  assertEquals([card.planned, card.prepaid, card.upcoming.length], [5, 2, 3]);
  const owing = journal();
  owing.client(1, "Лев");
  owing.block(1, 1, 1, T0);
  owing.lesson(1, 1, T0 + DAY);
  owing.completed(1);
  owing.block(2, 1, 3, T0 + DAY);
  owing.paid(1, 1, 2, 3);
  const both = cardOf(owing.events);
  assertEquals([both.row.debt, both.prepaid], [1, 3], "one block does not pay for another");
});

Deno.test("card: a client in the archive keeps its card, without the lessons to come", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 2, T0);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  j.lesson(2, 1, NOW + DAY);
  assertEquals(cardOf(j.events).isArchived, false);
  j.clientChanged(1, "archived");
  const card = cardOf(j.events);
  assertEquals([card.isArchived, card.upcoming, card.planned, card.row.next], [true, [], 0, null]);
  assertEquals([card.row.debt, card.blocks.length, card.history.length], [1, 1, 1]);
});
