// A hybrid logical clock: milliseconds of the UTC epoch in the high bits and a
// counter in the low ten, one non-negative safe integer. The clock is never
// read here: the shell passes the current moment in.
import { err, ok, type Result } from "./result.ts";
import type { Time } from "./time.brand.ts";

export type Hlc = number & { readonly __brand: "Hlc" };

export type HlcError = { readonly kind: "range" };

// Only a non-negative safe integer is a clock value: a fraction, NaN, an
// infinity, a negative or anything beyond ±(2^53-1) is not.
export function hlc(value: number): Result<Hlc, HlcError> {
  return Number.isSafeInteger(value) && value >= 0 ? ok(value as Hlc) : err({ kind: "range" });
}

// The value is a safe integer by construction and 1024 is a power of two, so
// the division is exact and the floor is lawful.
export function wallOf(at: Hlc): Time {
  return Math.floor(at / 1024) as Time;
}
