// expect: tsgo TS2322
// A moment is not a clock value: Time is milliseconds, Hlc is milliseconds ·
// 2^10 + counter, though both are numbers.
import type { Hlc } from "../../../src/domain/hlc.brand.ts";
import type { Time } from "../../../src/domain/time.brand.ts";

export function mix(now: Time): Hlc {
  return now;
}
