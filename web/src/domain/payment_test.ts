// A payment of a debt split over the client's blocks, and the payments that
// wait for a receipt.
import { assertEquals, assertThrows } from "../testing/assert.ts";
import {
  block,
  client,
  DAY,
  day,
  event,
  journal,
  must,
  part,
  payment,
  T0,
} from "./fixture_test.ts";
import { type BlockState, fold } from "./fold.ts";
import { MAX_SUM, type Money, money, ZERO_MONEY } from "./money.brand.ts";
import {
  DEBT_SPLIT_STEP,
  lessonPrice,
  lessonsOf,
  paymentParts,
  pendingReceipts,
  splitDebtPayment,
} from "./payment.ts";

const m = (minor: number): Money => must(money(minor));

// Blocks in FIFO order, numbered from 1: [purchased, attended, paid].
function blocksOf(...counts: readonly (readonly [number, number, number])[]): BlockState[] {
  return counts.map(([purchased, attended, paid], i) => ({
    id: block(i + 1),
    event: event(i + 1),
    client: client(1),
    purchased,
    purchasedOn: day(T0),
    attended,
    paid,
    price: ZERO_MONEY,
    paidAmount: ZERO_MONEY,
  }));
}

// The parts as [block number, amount, lessons], or the kind of the error.
function split(blocks: readonly BlockState[], amount: number, lessons: number, step?: number) {
  const r = splitDebtPayment(blocks, m(amount), lessons, step === undefined ? undefined : m(step));
  if (!r.ok) {
    return r.error.kind;
  }
  return r.value.map((p) => [
    blocks.findIndex((b) => b.id === p.block_id) + 1,
    p.amount,
    p.lessons_count,
  ]);
}

Deno.test("splitDebtPayment: the debt of one block", () => {
  assertEquals(split(blocksOf([5, 4, 2]), 300_000, 2), [[1, 300_000, 2]]);
});

Deno.test("splitDebtPayment: the owing blocks oldest first, up to the debt of each", () => {
  const blocks = blocksOf([5, 5, 3], [5, 5, 5], [5, 2, 0]);
  assertEquals(split(blocks, 600_000, 4), [
    [1, 300_000, 2],
    [3, 300_000, 2],
  ]);
  assertEquals(split(blocks, 450_000, 3), [
    [1, 300_000, 2],
    [3, 150_000, 1],
  ]);
  assertEquals(split(blocks, 300_000, 2), [[1, 300_000, 2]]);
});

Deno.test("splitDebtPayment: whole rubles per lesson, the larger parts and kopecks last", () => {
  assertEquals(DEBT_SPLIT_STEP, 100);
  const blocks = blocksOf([5, 5, 4], [5, 2, 0]);
  // 3 333 + 3 333 + 3 334 ₽.
  assertEquals(split(blocks, 1_000_000, 3), [
    [1, 333_300, 1],
    [2, 666_700, 2],
  ]);
  assertEquals(split(blocks, 900_050, 3), [
    [1, 300_000, 1],
    [2, 600_050, 2],
  ]);
  // Less than a ruble: all of it on the last lesson.
  assertEquals(split(blocks, 1, 3), [
    [1, 0, 1],
    [2, 1, 2],
  ]);
  // 3 300 + 3 300 + 3 400 ₽.
  assertEquals(split(blocks, 1_000_000, 3, 10_000), [
    [1, 330_000, 1],
    [2, 670_000, 2],
  ]);
});

Deno.test("splitDebtPayment: lessons past the debt go to unpaid ones, oldest first", () => {
  // Owed: 1 in block 1, 1 in block 2; then 4 unpaid in block 2, 5 in block 3.
  const blocks = blocksOf([5, 5, 4], [5, 1, 0], [5, 0, 0]);
  assertEquals(split(blocks, 800_000, 8), [
    [1, 100_000, 1],
    [2, 500_000, 5],
    [3, 200_000, 2],
  ]);
});

Deno.test("splitDebtPayment: a debt of a newer block goes before a prepayment of an older", () => {
  const blocks = blocksOf([5, 3, 3], [5, 2, 0]);
  assertEquals(split(blocks, 200_000, 2), [[2, 200_000, 2]]);
  // The parts stay in the order of the blocks: the larger is the newer's.
  assertEquals(split(blocks, 1_000_000, 3), [
    [1, 333_300, 1],
    [2, 666_700, 2],
  ]);
});

Deno.test("splitDebtPayment: lessons no block has room for go to the one that took last", () => {
  assertEquals(split(blocksOf([2, 2, 1]), 500_000, 5), [[1, 500_000, 5]]);
  assertEquals(split(blocksOf([2, 2, 1], [3, 1, 0]), 600_000, 6), [
    [1, 100_000, 1],
    [2, 500_000, 5],
  ]);
  // Block 2 took its debt, block 1 its unpaid lessons after that.
  assertEquals(split(blocksOf([5, 2, 0], [1, 1, 0]), 1_000_000, 10), [
    [1, 900_000, 9],
    [2, 100_000, 1],
  ]);
});

Deno.test("splitDebtPayment: money without lessons goes to the oldest block that owes", () => {
  assertEquals(split(blocksOf([5, 3, 3], [5, 2, 1], [5, 1, 0]), 100_000, 0), [[2, 100_000, 0]]);
});

Deno.test("splitDebtPayment: the sum is not checked against the lessons", () => {
  const blocks = blocksOf([5, 2, 0]);
  assertEquals(split(blocks, 0, 2), [[1, 0, 2]]);
  assertEquals(split(blocks, 0, 0), [[1, 0, 0]]);
  assertEquals(split(blocks, 9_000_000, 1), [[1, 9_000_000, 1]]);
});

Deno.test("splitDebtPayment: no block to take it is an error", () => {
  assertEquals(split([], 100_000, 1), "no_block");
  assertEquals(split([], 100_000, 0), "no_block");
  // Paid whole, and paid past the size.
  assertEquals(split(blocksOf([5, 3, 5], [2, 1, 4]), 100_000, 1), "no_block");
  // Lessons to prepay, but nothing owed: money alone has no place.
  assertEquals(split(blocksOf([5, 3, 3]), 100_000, 0), "no_block");
});

Deno.test("splitDebtPayment: a thousand lessons at most, whole and not negative", () => {
  const blocks = blocksOf([5, 2, 0]);
  assertEquals(split(blocks, 100_000, 1000), [[1, 100_000, 1000]]);
  for (const lessons of [1001, -1, 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assertEquals(split(blocks, 100_000, lessons), "parts", String(lessons));
  }
  assertEquals(split(blocks, 100_000, 1, 0), "step");
});

Deno.test("splitDebtPayment: a payment is not negative and within the largest sum", () => {
  const blocks = blocksOf([5, 2, 0]);
  assertEquals(split(blocks, -100, 1), "amount");
  assertEquals(split(blocks, -100, 0), "amount");
  assertEquals(split(blocks, 100_000_000_001, 1), "amount");
  assertEquals(split(blocks, 100_000_000_001, 0), "amount");
});

Deno.test("splitDebtPayment: the parts add up to the sum and the lessons, each block once", () => {
  const blocks = blocksOf([3, 3, 1], [1, 1, 1], [4, 3, 0], [5, 0, 2], [2, 0, 0]);
  for (const amount of [0, 1, 99, 100, 12_345, 1_000_001, 100_000_000_000]) {
    for (let lessons = 0; lessons <= 20; lessons++) {
      const parts = split(blocks, amount, lessons);
      if (typeof parts === "string") {
        throw new Error(`${amount}/${lessons}: ${parts}`);
      }
      const name = `${amount}/${lessons}`;
      assertEquals(
        parts.reduce((sum, p) => sum + (p[1] ?? 0), 0),
        amount,
        name,
      );
      assertEquals(
        parts.reduce((sum, p) => sum + (p[2] ?? 0), 0),
        lessons,
        name,
      );
      assertEquals(new Set(parts.map((p) => p[0])).size, parts.length, name);
    }
  }
});

Deno.test("pendingReceipts: only pending ones, the oldest paid first, of any day", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.paid(1, 1, null, 1, { paidAt: T0 + 2 * DAY, receipt: "pending" });
  j.paid(2, 1, null, 1, { paidAt: T0, receipt: "issued" });
  j.paid(3, 1, null, 1, { paidAt: T0, receipt: "none" });
  j.paid(5, 2, null, 1, { paidAt: T0 - 40 * DAY, receipt: "pending" });
  // Paid at one moment: in the order written, not by id.
  j.paid(4, 1, null, 1, { paidAt: T0 + 2 * DAY, receipt: "pending" });
  j.voided(j.paid(6, 1, null, 1, { paidAt: T0, receipt: "pending" }));
  const ids = () => pendingReceipts(fold(j.events)).map((p) => p.id);
  assertEquals(ids(), [payment(5), payment(1), payment(4)]);
  j.paymentChanged(1, { receipt_status: "issued" });
  j.paymentChanged(3, { receipt_status: "pending" });
  j.paymentChanged(4, { note: "позже" });
  assertEquals(ids(), [payment(5), payment(3), payment(4)]);
});

Deno.test("pendingReceipts: a payment over two blocks is one line with its total", () => {
  const j = journal();
  j.client(1, "Лань");
  j.block(1, 1, 5, T0);
  j.block(2, 1, 5, T0);
  const parts = [part(1, 300_000, 2), part(2, 450_000, 3)] as const;
  j.paidParts(1, 1, parts, { receipt: "pending" });
  assertEquals(
    pendingReceipts(fold(j.events)).map((p) => p.total),
    [750_000],
  );
});

// The parts of one payment form as [block number, amount, lessons] (the new
// block is number 9), or the kind of the error.
function draft(
  blocks: readonly BlockState[],
  debt: readonly [number, number] | null,
  fresh: readonly [number, number, boolean] | null,
) {
  const r = paymentParts(blocks, {
    debt: debt === null ? null : { amount: m(debt[0]), lessons: debt[1] },
    fresh:
      fresh === null
        ? null
        : { block: block(9), purchased: fresh[0], price: m(fresh[1]), isLater: fresh[2] },
  });
  if (!r.ok) {
    return r.error.kind;
  }
  return r.value.map((p) => [
    p.block_id === block(9) ? 9 : blocks.findIndex((b) => b.id === p.block_id) + 1,
    p.amount,
    p.lessons_count,
  ]);
}

Deno.test("paymentParts: the debt split over the blocks, then the new block", () => {
  const blocks = blocksOf([5, 5, 3], [5, 2, 0]);
  assertEquals(draft(blocks, [600_000, 4], null), [
    [1, 300_000, 2],
    [2, 300_000, 2],
  ]);
  assertEquals(draft(blocks, null, [5, 750_000, false]), [[9, 750_000, 5]]);
  assertEquals(draft(blocks, [300_000, 2], [10, 1_400_000, false]), [
    [1, 300_000, 2],
    [9, 1_400_000, 10],
  ]);
});

Deno.test("paymentParts: a block paid later has no part; nothing paid, no parts", () => {
  const blocks = blocksOf([5, 5, 3]);
  assertEquals(draft(blocks, null, [5, 750_000, true]), []);
  assertEquals(draft(blocks, [300_000, 2], [5, 750_000, true]), [[1, 300_000, 2]]);
  assertEquals(draft(blocks, null, null), []);
});

Deno.test("paymentParts: the new block is not one of those the debt goes to", () => {
  // No debt and no unpaid lesson: the debt part has no block, the new one
  // would take it.
  assertEquals(draft(blocksOf([5, 5, 5]), [300_000, 2], [5, 750_000, false]), "no_block");
  assertEquals(draft([], [300_000, 2], [5, 750_000, false]), "no_block");
});

Deno.test("paymentParts: the errors of the split, and a total past the largest sum", () => {
  const blocks = blocksOf([5, 5, 3]);
  assertEquals(draft(blocks, [300_000, 1001], null), "parts");
  assertEquals(draft(blocks, [MAX_SUM + 1, 2], null), "amount");
  assertEquals(draft(blocks, [MAX_SUM, 2], [5, 1, false]), "total");
  assertEquals(draft(blocks, [MAX_SUM - 1, 2], [5, 1, false]), [
    [1, MAX_SUM - 1, 2],
    [9, 1, 5],
  ]);
  // Paid later, the block's price is not received: the total holds.
  assertEquals(draft(blocks, [MAX_SUM, 2], [5, 1, true]), [[1, MAX_SUM, 2]]);
});

Deno.test("lessonsOf: a whole number of lessons from the least to 1000", () => {
  assertEquals(lessonsOf("5", 1), 5);
  assertEquals(lessonsOf(" 10 ", 1), 10);
  assertEquals(lessonsOf("1000", 1), 1000);
  assertEquals(lessonsOf("0", 0), 0);
  assertEquals(lessonsOf("0", 1), null);
  assertEquals(lessonsOf("1001", 1), null);
  assertEquals(lessonsOf("", 0), null);
  assertEquals(lessonsOf(" ", 0), null);
  assertEquals(lessonsOf("2.5", 1), null);
  assertEquals(lessonsOf("-1", 0), null);
  assertEquals(lessonsOf("1e2", 1), null);
  assertEquals(lessonsOf("0x10", 1), null);
});

Deno.test("lessonPrice: the price of a block divided by its lessons, whole rubles", () => {
  // 10 000 ₽ for 3 lessons: 3 333,33… ₽ down.
  assertEquals(lessonPrice(m(1_000_000), 3), 333_300);
  // 100 ₽ for 3 lessons: 33,33… ₽ down.
  assertEquals(lessonPrice(m(10_000), 3), 3_300);
  // 50 ₽ for 100 lessons: 0,5 ₽ up.
  assertEquals(lessonPrice(m(5_000), 100), 100);
  // 10 ₽ for 30 lessons: 0,33… ₽ down to nothing, «пока так».
  assertEquals(lessonPrice(m(1_000), 30), 0);
  // 7 500 ₽ for 5 lessons: 1 500 ₽ whole.
  assertEquals(lessonPrice(m(750_000), 5), 150_000);
  // 1 000,50 ₽ for one lesson: 0,5 ₽ up.
  assertEquals(lessonPrice(m(100_050), 1), 100_100);
});

Deno.test("lessonPrice: a number of lessons outside 1..1000 is a program error", () => {
  assertThrows(() => lessonPrice(m(100_000), 0));
  assertThrows(() => lessonPrice(m(100_000), 1001));
});

Deno.test("lessonPrice: 1000 lessons is still a number of lessons", () => {
  // 1 000 ₽ for 1 000 lessons: 1 ₽ each; the bound itself is not an error.
  assertEquals(lessonPrice(m(100_000), 1000), 100);
});
