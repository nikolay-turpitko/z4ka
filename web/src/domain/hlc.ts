// The next clock value of a journal event: the largest of the last event, the
// received remote event and the wall clock, so time never goes back.
import { type Hlc, type HlcError, hlc } from "./hlc.brand.ts";
import type { Result } from "./result.ts";
import type { Time } from "./time.brand.ts";

export function hlcNext(last: Hlc | null, now: Time): Result<Hlc, HlcError> {
  return next(last, null, now);
}

export function hlcRecv(last: Hlc | null, remote: Hlc, now: Time): Result<Hlc, HlcError> {
  return next(last, remote, now);
}

// The counter carries into the next millisecond on its own: `last + 1` is a
// lawful candidate and `hlc` checks the whole sum again.
function next(last: Hlc | null, remote: Hlc | null, now: Time): Result<Hlc, HlcError> {
  let value = now * 1024;
  if (last !== null && last + 1 > value) {
    value = last + 1;
  }
  if (remote !== null && remote + 1 > value) {
    value = remote + 1;
  }
  return hlc(value);
}
