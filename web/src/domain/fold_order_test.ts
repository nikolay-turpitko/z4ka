// The fold does not depend on the order of the journal: one order everywhere
// gives one state.
import { assertEquals } from "../testing/assert.ts";
import { block, DAY, journal, lesson, MINUTE, payment, T0 } from "./fixture_test.ts";
import { fold, type State } from "./fold.ts";
import type { JournalEvent } from "./journal.ts";

// Two completed lessons wait for a block; two blocks written at one moment on two
// devices take them in `eventOrder` (dev-b's block has the smaller `seq`, so
// `dev` must outrank it); lesson 3 is created and completed at one
// moment on one device, so only `seq` orders it.
function testJournal(): readonly JournalEvent[] {
  const j = journal();
  j.client(1, "Лань", { at: T0 });
  j.lesson(1, 1, T0 + DAY, { at: T0 + MINUTE });
  j.lesson(2, 1, T0 + DAY, { at: T0 + 2 * MINUTE });
  j.completed(1, { at: T0 + 10 * MINUTE });
  j.completed(2, { at: T0 + 11 * MINUTE });
  j.block(1, 1, 1, T0, { at: T0 + 20 * MINUTE, dev: "dev-b" });
  j.block(2, 1, 1, T0, { at: T0 + 20 * MINUTE });
  j.lesson(3, 1, T0 + DAY, { at: T0 + 30 * MINUTE });
  j.completed(3, { at: T0 + 30 * MINUTE });
  // Two changes at one moment: dev-b has the smaller number and still wins.
  j.paid(1, 1, 1, 1, { at: T0 + 40 * MINUTE, receipt: "pending" });
  j.paymentChanged(1, { receipt_status: "issued" }, { at: T0 + 50 * MINUTE, dev: "dev-b" });
  j.paymentChanged(1, { receipt_status: "none" }, { at: T0 + 50 * MINUTE });
  return j.events;
}

Deno.test("fold: the order journal folds as expected", () => {
  const s = fold(testJournal());
  assertEquals(s.lessons.get(lesson(1))?.block, block(2));
  assertEquals(s.lessons.get(lesson(2))?.block, block(1));
  assertEquals(s.lessons.get(lesson(3))?.status, "completed");
  assertEquals(s.lessons.get(lesson(3))?.block, null);
  assertEquals(s.payments.get(payment(1))?.receiptStatus, "issued");
});

// The maps as data, each in insertion order, so assertEquals sees the order too.
function snapshot(s: State): unknown {
  return {
    clients: [...s.clients.entries()],
    blocks: [...s.blocks.entries()],
    lessons: [...s.lessons.entries()],
    payments: [...s.payments.entries()],
  };
}

Deno.test("fold: any order of the journal gives the same state", () => {
  const events = testJournal();
  const expected = snapshot(fold(events));
  const n = events.length;
  // Every rotation and every rotation reversed: 2 × n orders, deterministic
  // and fast, unlike all permutations or random shuffles.
  for (let k = 0; k < n; k++) {
    const rotated = [...events.slice(k), ...events.slice(0, k)];
    for (const order of [rotated, [...rotated].reverse()]) {
      assertEquals(snapshot(fold(order)), expected, `order ${order.map((e) => e.seq).join(",")}`);
    }
  }
});
