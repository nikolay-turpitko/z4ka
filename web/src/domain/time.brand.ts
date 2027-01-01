// A moment in time: milliseconds of the UTC epoch, a brand on number. The
// clock is never read here: the shell passes the current moment in (`now`).
import { err, ok, type Result } from "./result.ts";

export type Time = number & { readonly __brand: "Time" };

export type TimeError = { readonly kind: "range" };

// The last moment a Date can hold, 100 million days from the epoch; the first
// is as far before it. Past them Date and Intl throw.
const MAX_TIME = 8_640_000_000_000_000;

// Only an integer within the range of Date is a moment: a fraction, NaN or an
// infinity is not.
export function time(ms: number): Result<Time, TimeError> {
  return Number.isSafeInteger(ms) && Math.abs(ms) <= MAX_TIME
    ? ok(ms as Time)
    : err({ kind: "range" });
}
