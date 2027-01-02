// The debt in money. It is for the lessons taken, not for the whole block.
import type { BlockState, State } from "./fold.ts";
import type { ClientId } from "./ids.brand.ts";
import { MAJOR_UNIT, type Money, type MoneyError, money } from "./money.brand.ts";
import { ok, type Result } from "./result.ts";

// Lessons of the block taken and not paid.
export function owedLessons(b: BlockState): number {
  return Math.max(0, b.attended - b.paid);
}

// Lessons of the block not paid, taken or not: a block sold to be paid later
// is unpaid whole until a payment comes.
export function unpaidLessons(b: BlockState): number {
  return Math.max(0, b.purchased - b.paid);
}

// Lessons of the block paid ahead: not taken yet.
export function prepaidLessons(b: BlockState): number {
  return Math.max(0, b.paid - b.attended);
}

// Lessons the client took that no block took: only a new block settles them.
export function unchargedLessons(s: State, client: ClientId): number {
  let n = 0;
  for (const l of s.lessons.values()) {
    if (l.client === client && l.status === "completed" && l.block === null) {
      n += 1;
    }
  }
  return n;
}

// What the client's `blocks` are owed for: the owed lessons of each at the
// price of one lesson there, summed exactly and rounded half up to a whole
// ruble once. An approximation to show, not a sum to record. Null when no
// lesson in the blocks is owed, whatever the prices.
export function debtMoney(blocks: readonly BlockState[]): Result<Money | null, MoneyError> {
  return lessonsMoney(blocks, owedLessons);
}

// The same for the unpaid lessons of the blocks, taken or not.
export function unpaidMoney(blocks: readonly BlockState[]): Result<Money | null, MoneyError> {
  return lessonsMoney(blocks, unpaidLessons);
}

// `count` lessons of each block at the price of one lesson there, summed
// exactly and rounded half up to a whole ruble once; null when no block has
// any. The fraction is kept in bigint: lessons × price may pass 2^53.
function lessonsMoney(
  blocks: readonly BlockState[],
  count: (b: BlockState) => number,
): Result<Money | null, MoneyError> {
  let isOwed = false;
  let over = 0n;
  let under = 1n;
  for (const b of blocks) {
    const owed = count(b);
    if (owed > 0) {
      isOwed = true;
      const purchased = BigInt(b.purchased);
      over = over * purchased + BigInt(owed) * BigInt(b.price) * under;
      under *= purchased;
    }
  }
  if (!isOwed) {
    return ok(null);
  }
  const unit = BigInt(MAJOR_UNIT);
  const units = (2n * over + unit * under) / (2n * unit * under);
  return money(Number(units * unit));
}
