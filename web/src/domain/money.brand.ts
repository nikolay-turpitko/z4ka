// A sum of money: an integer number of minor units of the currency (kopecks,
// tyiyns, tetri: 1/100 of the major unit), a brand on number. The currency is
// a field of the workspace, not a part of the sum: there is no currency code,
// conversion or exchange rate here. Only addition, subtraction and comparison
// exist; division, percentages and splitting are separate functions with a
// named rounding rule.
import { err, ok, type Result } from "./result.ts";

export type Money = number & { readonly __brand: "Money" };

export type MoneyError = { readonly kind: "range" };

// Only a safe integer is a sum: a fraction, NaN, an infinity and anything
// beyond ±(2^53-1) is not.
export function money(minor: number): Result<Money, MoneyError> {
  return Number.isSafeInteger(minor) ? ok(minor as Money) : err({ kind: "range" });
}

// A sum of two valid sums may fall outside the range, so the result goes
// through the constructor again.
export function addMoney(a: Money, b: Money): Result<Money, MoneyError> {
  return money(a + b);
}

export function subtractMoney(a: Money, b: Money): Result<Money, MoneyError> {
  return money(a - b);
}

// Constants, so they need no check at run time. The major unit is 100 minor
// ones for every currency of the product.
export const ZERO_MONEY = 0 as Money;
export const MAJOR_UNIT = 100 as Money;

// The largest price or payment the input and the codec take: a billion of the
// major unit (provisional). Some 90 000 of them still
// add up to a safe integer.
export const MAX_SUM = 100_000_000_000 as Money;

// The most parts a sum is split into; a block and a part of a payment hold no
// more lessons than that (provisional).
export const MAX_PARTS = 1000;

export type SplitError = { readonly kind: "parts" } | { readonly kind: "step" };

export type Larger = "first" | "last";

// Splitting has no division: the caller names the rounding step and the side
// the larger parts go to. Every part is a multiple of the step and the parts
// add up to the total exactly: the amount below one step goes to the last part,
// the whole steps are spread so the parts differ by at most one step, and the
// larger ones (by modulus) go last. `larger: "first"` is the same array
// reversed. The `as` is lawful for the same reason as in `money`: every part
// lies within the total, so `money` would accept it again.
export function splitMoney(
  total: Money,
  parts: number,
  step: Money,
  larger: Larger,
): Result<readonly Money[], SplitError> {
  if (!Number.isSafeInteger(parts) || parts < 1 || parts > MAX_PARTS) {
    return err({ kind: "parts" });
  }
  if (!(step > 0)) {
    return err({ kind: "step" });
  }
  const left = total % step;
  const units = (total - left) / step;
  const r = units % parts;
  const q = (units - r) / parts;
  const result: Money[] = [];
  for (let i = 0; i < parts; i += 1) {
    const stepCount = i >= parts - Math.abs(r) ? q + Math.sign(r) : q;
    const extra = i === parts - 1 ? left : 0;
    result.push((stepCount * step + extra) as Money);
  }
  return ok(larger === "first" ? result.reverse() : result);
}
