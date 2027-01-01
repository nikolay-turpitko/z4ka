// Hybrid logical clock: a millisecond and a counter in one safe integer.
import { assertEquals } from "../testing/assert.ts";
import { type Hlc, hlc, wallOf } from "./hlc.brand.ts";
import { hlcNext, hlcRecv } from "./hlc.ts";
import { type Time, time } from "./time.brand.ts";

const T = Date.UTC(2026, 11, 15, 10, 7, 30);
const MAX = Number.MAX_SAFE_INTEGER;
const RANGE = { ok: false, error: { kind: "range" } };

function moment(ms: number): Time {
  const r = time(ms);
  if (!r.ok) {
    throw new Error(`time(${ms}) rejected`);
  }
  return r.value;
}

function h(value: number): Hlc {
  const r = hlc(value);
  if (!r.ok) {
    throw new Error(`hlc(${value}) rejected`);
  }
  return r.value;
}

Deno.test("hlcNext on an empty journal is now shifted by ten bits", () => {
  assertEquals(hlcNext(null, moment(T)), { ok: true, value: 1_840_465_152_000_000 });
});

Deno.test("hlcNext keeps the counter inside the same millisecond", () => {
  assertEquals(hlcNext(h(T * 1024), moment(T)), { ok: true, value: T * 1024 + 1 });
});

Deno.test("hlcNext never goes back when the phone clock lags", () => {
  assertEquals(hlcNext(h(T * 1024 + 5), moment(T - 1000)), { ok: true, value: T * 1024 + 6 });
});

Deno.test("hlcNext takes the wall clock when it is ahead", () => {
  assertEquals(hlcNext(h(T * 1024 + 5), moment(T + 1)), { ok: true, value: (T + 1) * 1024 });
});

Deno.test("hlcNext carries the counter into the next millisecond", () => {
  const next = hlcNext(h(T * 1024 + 1023), moment(T));
  assertEquals(next, { ok: true, value: (T + 1) * 1024 });
  if (next.ok) {
    assertEquals(wallOf(next.value), T + 1);
  }
});

Deno.test("hlcNext rejects a result out of range", () => {
  assertEquals(hlcNext(h(MAX), moment(T)), RANGE);
  assertEquals(hlcNext(null, moment(-1)), RANGE);
});

Deno.test("hlcNext accepts the largest moment whose value is still safe", () => {
  assertEquals(hlcNext(null, moment(8_796_093_022_207)), {
    ok: true,
    value: 9_007_199_254_739_968,
  });
  assertEquals(hlcNext(null, moment(8_796_093_022_208)), RANGE);
});

Deno.test("hlcRecv steps past the remote event", () => {
  assertEquals(hlcRecv(h(T * 1024 + 2), h((T + 5000) * 1024 + 7), moment(T)), {
    ok: true,
    value: 1_840_465_157_120_008,
  });
});

Deno.test("hlcRecv steps past the last event", () => {
  assertEquals(hlcRecv(h((T + 9) * 1024), h(T * 1024), moment(T)), {
    ok: true,
    value: (T + 9) * 1024 + 1,
  });
});

Deno.test("hlcRecv never repeats the remote value of the same millisecond", () => {
  assertEquals(hlcRecv(null, h(T * 1024), moment(T)), { ok: true, value: T * 1024 + 1 });
});

Deno.test("hlcRecv takes now for an empty journal or rejects a remote at the limit", () => {
  assertEquals(hlcRecv(null, h(5), moment(T)), { ok: true, value: T * 1024 });
  assertEquals(hlcRecv(null, h(MAX), moment(T)), RANGE);
});

Deno.test("hlc accepts non-negative safe integers", () => {
  assertEquals(hlc(0), { ok: true, value: 0 });
  assertEquals(hlc(MAX), { ok: true, value: MAX });
});

Deno.test("hlc rejects a fraction, a negative, an infinity and unsafe integers", () => {
  for (const value of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
    assertEquals(hlc(value), RANGE, String(value));
  }
});

Deno.test("wallOf drops the counter", () => {
  assertEquals(wallOf(h(T * 1024 + 1023)), T);
  assertEquals(wallOf(h(MAX)), 8_796_093_022_207);
});
