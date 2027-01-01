// The debt in money for the lessons taken.
import { assertEquals } from "../testing/assert.ts";
import { debtMoney, unchargedLessons, unpaidLessons, unpaidMoney } from "./debt.ts";
import { block, client, day, event, journal, must, T0 } from "./fixture_test.ts";
import type { BlockState } from "./fold.ts";
import { fold } from "./fold.ts";
import { money, ZERO_MONEY } from "./money.brand.ts";

const MAX = Number.MAX_SAFE_INTEGER;

// A client's blocks: [purchased, attended, paid, price].
function blocksOf(...counts: readonly (readonly [number, number, number, number])[]) {
  return counts.map(
    ([purchased, attended, paid, price], i): BlockState => ({
      id: block(i + 1),
      event: event(i + 1),
      client: client(1),
      purchased,
      purchasedOn: day(T0),
      attended,
      paid,
      price: must(money(price)),
      paidAmount: ZERO_MONEY,
    }),
  );
}

function debtOf(...counts: readonly (readonly [number, number, number, number])[]) {
  const r = debtMoney(blocksOf(...counts));
  return r.ok ? r.value : r.error.kind;
}

function unpaidOf(...counts: readonly (readonly [number, number, number, number])[]) {
  const r = unpaidMoney(blocksOf(...counts));
  return r.ok ? r.value : r.error.kind;
}

Deno.test("debtMoney: the owed lessons at the price of a lesson in their block", () => {
  assertEquals(debtOf([5, 4, 2, 750_000]), 300_000);
  assertEquals(debtOf([5, 5, 2, 750_000], [10, 1, 0, 1_200_000], [5, 0, 0, 900_000]), 570_000);
});

Deno.test("debtMoney: null when no block is owed for, 0 at a zero price", () => {
  assertEquals(debtOf(), null);
  assertEquals(debtOf([5, 2, 2, 750_000], [5, 0, 0, 750_000]), null);
  // A prepayment does not cancel the debt of another block.
  assertEquals(debtOf([5, 0, 5, 750_000], [5, 1, 0, 750_000]), 150_000);
  assertEquals(debtOf([5, 1, 3, 750_000]), null);
  assertEquals(debtOf([5, 2, 0, 0]), 0);
});

Deno.test("debtMoney: rounded to a whole ruble half up, once per client", () => {
  // 0.50 ₽ up, 0.495 ₽ down.
  assertEquals(debtOf([2, 1, 0, 100]), 100);
  assertEquals(debtOf([2, 1, 0, 99]), 0);
  // 3 333.33 ₽ and 6 666.67 ₽.
  assertEquals(debtOf([3, 1, 0, 1_000_000]), 333_300);
  assertEquals(debtOf([3, 2, 0, 1_000_000]), 666_700);
  // Three times 33.33… ₽ is 100 ₽, not three times 33 ₽.
  const third = [3, 1, 0, 10_000] as const;
  assertEquals(debtOf(third, third, third), 10_000);
  // 0.25 ₽ twice is a half.
  assertEquals(debtOf([4, 1, 0, 100], [4, 1, 0, 100]), 100);
});

Deno.test("debtMoney: exact past 2^53, a debt out of range is an error", () => {
  assertEquals(debtOf([7, 5, 0, MAX]), 6_433_713_753_386_400);
  assertEquals(debtOf([3, 2, 0, MAX]), 6_004_799_503_160_700);
  // …667.497 ₽, down; lessons × price as a number would give ….501, up.
  assertEquals(debtOf([10, 9, 0, 9_007_199_254_740_833]), 8_106_479_329_266_700);
  assertEquals(debtOf([1, 1, 0, MAX], [1, 1, 0, MAX]), "range");
});

Deno.test("unpaidLessons: the block's lessons not paid, taken or not", () => {
  const lessons = (purchased: number, attended: number, paid: number): number => {
    const [b] = blocksOf([purchased, attended, paid, 750_000]);
    return b === undefined ? -1 : unpaidLessons(b);
  };
  assertEquals(lessons(5, 0, 0), 5);
  assertEquals(lessons(5, 2, 0), 5);
  assertEquals(lessons(5, 2, 2), 3);
  assertEquals(lessons(5, 1, 5), 0);
  assertEquals(lessons(5, 5, 5), 0);
});

Deno.test("unpaidMoney: the unpaid lessons at the price of a lesson, null when all are paid", () => {
  assertEquals(unpaidOf(), null);
  assertEquals(unpaidOf([5, 0, 0, 750_000]), 750_000);
  assertEquals(unpaidOf([5, 2, 2, 750_000], [10, 0, 5, 1_200_000]), 1_050_000);
  assertEquals(unpaidOf([5, 0, 5, 750_000]), null);
  assertEquals(unpaidOf([3, 0, 2, 1_000_000]), 333_300);
  assertEquals(unpaidOf([5, 0, 0, 0]), 0);
});

Deno.test("unchargedLessons: the client's completions no block took", () => {
  const j = journal();
  j.client(1, "Кит");
  j.client(2, "Лань");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, T0 + 1);
  j.completed(1);
  j.lesson(2, 2, T0 + 2);
  j.completed(2);
  j.lesson(3, 2, T0 + 3);
  j.completed(3);
  j.lesson(4, 2, T0 + 4);
  const s = fold(j.events);
  assertEquals(unchargedLessons(s, client(1)), 0, "the block took it");
  assertEquals(unchargedLessons(s, client(2)), 2, "the planned one is not taken");
  assertEquals(unchargedLessons(s, client(3)), 0, "no such client");
});
