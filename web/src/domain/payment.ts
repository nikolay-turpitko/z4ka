// Payments: the split of a debt payment over the client's blocks, and those
// that wait for a receipt.
import type { BlockState, PaymentState, State } from "./fold.ts";
import type { BlockId } from "./ids.brand.ts";
import type { NonEmpty, PaymentPart } from "./journal.ts";
import {
  addMoney,
  MAJOR_UNIT,
  MAX_PARTS,
  MAX_SUM,
  type Money,
  money,
  type SplitError,
  splitMoney,
  ZERO_MONEY,
} from "./money.brand.ts";
import { err, ok, type Result } from "./result.ts";

// The sum is shared between the lessons in whole rubles: provisional («пока
// так»), the rounding step is to be a setting of the workspace.
export const DEBT_SPLIT_STEP: Money = MAJOR_UNIT;

// amount: the sum is negative or past the largest one; no_block: no block can take the payment; parts:
// the number of lessons is not a whole one from 0 to 1000; step: the step is
// not positive.
export type SplitDebtError =
  | SplitError
  | { readonly kind: "amount" }
  | { readonly kind: "no_block" };

// How many of the paid lessons each block takes, by its index in `blocks`: the
// owed ones first, then the unpaid ones, each oldest first; what is left goes
// to the block that took last. Null when no block took any.
function lessonsPerBlock(blocks: readonly BlockState[], lessons: number): readonly number[] | null {
  const taken = blocks.map(() => 0);
  let left = lessons;
  let last = -1;
  const take = (room: (b: BlockState) => number): void => {
    blocks.forEach((b, i) => {
      const before = taken[i] ?? 0;
      const n = Math.min(left, room(b) - b.paid - before);
      if (n > 0) {
        taken[i] = before + n;
        left -= n;
        last = i;
      }
    });
  };
  take((b) => b.attended);
  take((b) => b.purchased);
  if (last === -1) {
    return null;
  }
  taken[last] = (taken[last] ?? 0) + left;
  return taken;
}

// Splits one payment of a client into a part per block. `blocks` are the
// client's, the oldest first (fifoBlocks). The sum is shared between the
// lessons by splitMoney, the larger shares last, and added up per block, so
// the parts give the sum back exactly. Money for no lessons goes whole to the
// oldest block that owes. The sum and the lessons are not checked against each
// other.
export function splitDebtPayment(
  blocks: readonly BlockState[],
  amount: Money,
  lessons: number,
  step: Money = DEBT_SPLIT_STEP,
): Result<NonEmpty<PaymentPart>, SplitDebtError> {
  if (amount < 0 || amount > MAX_SUM) {
    return err({ kind: "amount" });
  }
  if (lessons === 0) {
    const owing = blocks.find((b) => b.attended > b.paid);
    return owing === undefined
      ? err({ kind: "no_block" })
      : ok([{ block_id: owing.id, amount, lessons_count: 0 }]);
  }
  const shares = splitMoney(amount, lessons, step, "last");
  if (!shares.ok) {
    return shares;
  }
  const taken = lessonsPerBlock(blocks, lessons);
  if (taken === null) {
    return err({ kind: "no_block" });
  }
  const parts: PaymentPart[] = [];
  let from = 0;
  blocks.forEach((b, i) => {
    const count = taken[i] ?? 0;
    if (count === 0) {
      return;
    }
    let sum = ZERO_MONEY;
    for (const share of shares.value.slice(from, from + count)) {
      const next = addMoney(sum, share);
      if (!next.ok) {
        // No share is negative and they add up to `amount`, a valid sum.
        throw new Error("splitDebtPayment: a part is larger than the payment");
      }
      sum = next.value;
    }
    from += count;
    parts.push({ block_id: b.id, amount: sum, lessons_count: count });
  });
  const [first, ...rest] = parts;
  return first === undefined ? err({ kind: "no_block" }) : ok([first, ...rest]);
}

// One payment form: the debt of the client's blocks, new
// lessons — a new block — or both. `debt`: the sum and the lessons it pays,
// split over the blocks; `fresh`: the new block, its price paid now unless
// `isLater`.
export type PaymentDraft = {
  readonly debt: { readonly amount: Money; readonly lessons: number } | null;
  readonly fresh: {
    readonly block: BlockId;
    readonly purchased: number;
    readonly price: Money;
    readonly isLater: boolean;
  } | null;
};

// total: the parts add up past the largest sum of a payment.
export type PaymentDraftError = SplitDebtError | { readonly kind: "total" };

// The parts of the one payment a form writes: the debt split
// over `blocks` (the client's, the oldest first; the new block is not among
// them), then the new block's price for all its lessons. Empty when nothing is
// paid now: a block paid later alone, or nothing at all.
export function paymentParts(
  blocks: readonly BlockState[],
  draft: PaymentDraft,
): Result<readonly PaymentPart[], PaymentDraftError> {
  const parts: PaymentPart[] = [];
  let total = ZERO_MONEY;
  if (draft.debt !== null) {
    const split = splitDebtPayment(blocks, draft.debt.amount, draft.debt.lessons);
    if (!split.ok) {
      return split;
    }
    parts.push(...split.value);
    total = draft.debt.amount;
  }
  const fresh = draft.fresh;
  if (fresh !== null && !fresh.isLater) {
    if (fresh.price < 0 || fresh.price > MAX_SUM) {
      return err({ kind: "amount" });
    }
    const sum = addMoney(total, fresh.price);
    if (!sum.ok || sum.value > MAX_SUM) {
      return err({ kind: "total" });
    }
    parts.push({ block_id: fresh.block, amount: fresh.price, lessons_count: fresh.purchased });
  }
  return ok(parts);
}

// A number of lessons typed in a form: a whole one from `least` to the most a
// block or a part holds (MAX_PARTS), digits only, edges trimmed; else null.
export function lessonsOf(text: string, least: 0 | 1): number | null {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return null;
  }
  const n = Number(trimmed);
  return n >= least && n <= MAX_PARTS ? n : null;
}

// The price of one lesson: the price of a block divided by its lessons exactly
// and rounded once to a whole ruble, half up.
// The number of lessons is a whole one from 1 to MAX_PARTS; the
// form checks it before, so anything else is a program error.
export function lessonPrice(total: Money, lessons: number): Money {
  if (!Number.isSafeInteger(lessons) || lessons < 1 || lessons > MAX_PARTS) {
    throw new Error(`lessonPrice: ${lessons} lessons`);
  }
  const units = Math.floor((2 * total + lessons * MAJOR_UNIT) / (2 * lessons * MAJOR_UNIT));
  const result = money(units * MAJOR_UNIT);
  if (!result.ok) {
    throw new Error("lessonPrice: the price is out of range");
  }
  return result.value;
}

// The payments that wait for a receipt, of any day, the oldest paid first; at
// one moment, in journal order (the map's). "none" is not here: the master
// tracks no receipt for that payment.
export function pendingReceipts(s: State): readonly PaymentState[] {
  return [...s.payments.values()]
    .filter((p) => p.receiptStatus === "pending")
    .sort((a, b) => a.paidAt - b.paidAt);
}
