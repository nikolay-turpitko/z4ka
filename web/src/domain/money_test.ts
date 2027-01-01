// Money: minor units of the currency as a brand.
import { assertEquals } from "../testing/assert.ts";
import { addMoney, type Money, money, splitMoney, subtractMoney } from "./money.brand.ts";

const MAX = Number.MAX_SAFE_INTEGER;

function m(minor: number): Money {
  const r = money(minor);
  if (!r.ok) {
    throw new Error(`money(${minor}) rejected`);
  }
  return r.value;
}

Deno.test("money accepts a safe integer of minor units", () => {
  assertEquals(money(1_000_000), { ok: true, value: 1_000_000 });
  assertEquals(money(0), { ok: true, value: 0 });
  assertEquals(money(-1), { ok: true, value: -1 });
  assertEquals(money(MAX), { ok: true, value: MAX });
  assertEquals(money(-MAX), { ok: true, value: -MAX });
});

Deno.test("money rejects what is not a safe integer", () => {
  for (const value of [
    0.5,
    -0.5,
    333_333.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
    2 ** 53,
    -(2 ** 53),
  ]) {
    assertEquals(money(value), { ok: false, error: { kind: "range" } }, String(value));
  }
});

Deno.test("addMoney adds exactly", () => {
  const first = addMoney(m(333_334), m(333_333));
  assertEquals(first, { ok: true, value: 666_667 });
  if (first.ok) {
    assertEquals(addMoney(first.value, m(333_333)), { ok: true, value: 1_000_000 });
  }
  assertEquals(addMoney(m(MAX), m(0)), { ok: true, value: MAX });
  assertEquals(addMoney(m(-5), m(3)), { ok: true, value: -2 });
});

Deno.test("addMoney rejects a sum out of range", () => {
  assertEquals(addMoney(m(MAX), m(1)), { ok: false, error: { kind: "range" } });
  assertEquals(addMoney(m(-MAX), m(-1)), { ok: false, error: { kind: "range" } });
});

Deno.test("subtractMoney subtracts exactly", () => {
  assertEquals(subtractMoney(m(1_000_000), m(333_334)), { ok: true, value: 666_666 });
  assertEquals(subtractMoney(m(0), m(1)), { ok: true, value: -1 });
  assertEquals(subtractMoney(m(-MAX), m(-1)), { ok: true, value: -MAX + 1 });
});

Deno.test("subtractMoney rejects a difference out of range", () => {
  assertEquals(subtractMoney(m(-MAX), m(1)), { ok: false, error: { kind: "range" } });
  assertEquals(subtractMoney(m(MAX), m(-1)), { ok: false, error: { kind: "range" } });
});

type SplitCase = {
  readonly total: number;
  readonly parts: number;
  readonly step: number;
  readonly expected: readonly number[];
};

const SPLIT_CASES: readonly SplitCase[] = [
  { total: 1_000_000, parts: 3, step: 10_000, expected: [330_000, 330_000, 340_000] },
  { total: 1_000_000, parts: 3, step: 1_000, expected: [333_000, 333_000, 334_000] },
  { total: 1_000_000, parts: 3, step: 1, expected: [333_333, 333_333, 333_334] },
  { total: 1_000_050, parts: 3, step: 10_000, expected: [330_000, 330_000, 340_050] },
  {
    total: 1_000_000,
    parts: 6,
    step: 10_000,
    expected: [160_000, 160_000, 170_000, 170_000, 170_000, 170_000],
  },
  { total: -1_000_000, parts: 3, step: 10_000, expected: [-330_000, -330_000, -340_000] },
  { total: -1_000_050, parts: 3, step: 10_000, expected: [-330_000, -330_000, -340_050] },
  { total: 0, parts: 4, step: 10_000, expected: [0, 0, 0, 0] },
  { total: 5_000, parts: 3, step: 10_000, expected: [0, 0, 5_000] },
  { total: 1_000_000, parts: 1, step: 10_000, expected: [1_000_000] },
  { total: MAX, parts: 2, step: 1, expected: [4_503_599_627_370_495, 4_503_599_627_370_496] },
  {
    total: MAX,
    parts: 3,
    step: 10_000,
    expected: [3_002_399_751_580_000, 3_002_399_751_580_000, 3_002_399_751_580_991],
  },
  {
    total: -MAX,
    parts: 7,
    step: 1,
    expected: [
      -1_286_742_750_677_284, -1_286_742_750_677_284, -1_286_742_750_677_284,
      -1_286_742_750_677_284, -1_286_742_750_677_285, -1_286_742_750_677_285,
      -1_286_742_750_677_285,
    ],
  },
];

Deno.test("splitMoney rounds the parts to the step, the larger ones last", () => {
  assertEquals(splitMoney(m(1_000_000), 3, m(10_000), "last"), {
    ok: true,
    value: [330_000, 330_000, 340_000],
  });
});

Deno.test("splitMoney splits by the table, the larger ones last", () => {
  for (const c of SPLIT_CASES) {
    assertEquals(
      splitMoney(m(c.total), c.parts, m(c.step), "last"),
      { ok: true, value: c.expected },
      `${c.total}/${c.parts}/${c.step}`,
    );
  }
});

Deno.test("splitMoney splits by the table, the larger ones first", () => {
  for (const c of SPLIT_CASES) {
    assertEquals(
      splitMoney(m(c.total), c.parts, m(c.step), "first"),
      { ok: true, value: [...c.expected].reverse() },
      `${c.total}/${c.parts}/${c.step}`,
    );
  }
  assertEquals(splitMoney(m(1_000_050), 3, m(10_000), "first"), {
    ok: true,
    value: [340_050, 330_000, 330_000],
  });
});

Deno.test("splitMoney splits into a thousand parts", () => {
  const r = splitMoney(m(1_000_000), 1000, m(1), "last");
  assertEquals(r.ok, true);
  if (r.ok) {
    assertEquals(r.value.length, 1000);
    assertEquals(
      r.value.every((part) => part === 1000),
      true,
    );
  }
});

Deno.test("splitMoney parts add up to the total", () => {
  for (const c of SPLIT_CASES) {
    const r = splitMoney(m(c.total), c.parts, m(c.step), "last");
    if (!r.ok) {
      throw new Error(`splitMoney(${c.total}) rejected`);
    }
    assertEquals(
      r.value.reduce((sum, part) => sum + part, 0),
      c.total,
      `${c.total}/${c.parts}/${c.step}`,
    );
  }
});

Deno.test("splitMoney rejects a number of parts out of range", () => {
  for (const parts of [0, -1, 1001, 2.5, Number.NaN]) {
    assertEquals(splitMoney(m(1_000_000), parts, m(10_000), "last"), {
      ok: false,
      error: { kind: "parts" },
    });
  }
});

Deno.test("splitMoney rejects a step that is not positive", () => {
  for (const step of [0, -10_000]) {
    assertEquals(splitMoney(m(1_000_000), 3, m(step), "last"), {
      ok: false,
      error: { kind: "step" },
    });
  }
});

Deno.test("splitMoney checks the parts before the step", () => {
  assertEquals(splitMoney(m(1_000_000), 0, m(0), "last"), {
    ok: false,
    error: { kind: "parts" },
  });
});
