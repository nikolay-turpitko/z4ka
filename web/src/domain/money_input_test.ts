// Parsing a typed sum of money.
import { assertEquals } from "../testing/assert.ts";
import { parseMoney } from "./money_input.ts";

const ACCEPTED: readonly (readonly [string, number])[] = [
  ["1500", 150000],
  ["1500,5", 150050],
  ["1500.50", 150050],
  ["1500,05", 150005],
  ["0,05", 5],
  ["0", 0],
  ["0,00", 0],
  ["007", 700],
  ["1 500", 150000],
  ["1\u00A0500", 150000],
  ["1\u202F500,50", 150050],
  ["1'500", 150000],
  ["1\u2019500", 150000],
  ["1 000 000", 100000000],
  ["10 00", 100000],
  ["1 000'000.5", 100000050],
  [" 1500 ", 150000],
  ["\t1 500,50\n", 150050],
  ["\u00A01500\u00A0", 150000],
  ["999999999,99", 99999999999],
  ["1 000 000 000", 100000000000],
  ["1 000 000 000.00", 100000000000],
];

const REJECTED: readonly (readonly [string, string])[] = [
  ["", "empty"],
  ["   ", "empty"],
  ["\u00A0", "empty"],
  ["1.500", "ambiguous"],
  ["1,500", "ambiguous"],
  ["1 500,500", "ambiguous"],
  ["1,5000", "ambiguous"],
  ["1.000,50", "invalid"],
  ["1,000.50", "invalid"],
  ["1.500.000", "invalid"],
  ["10,", "invalid"],
  ["10.", "invalid"],
  [",5", "invalid"],
  [".50", "invalid"],
  ["1  500", "invalid"],
  ["1 \u00A0500", "invalid"],
  ["'1500", "invalid"],
  ["1500'", "invalid"],
  ["1500 ,50", "invalid"],
  ["1500, 50", "invalid"],
  ["1500,5 0", "invalid"],
  ["1_500", "invalid"],
  ["-1500", "invalid"],
  ["+1500", "invalid"],
  ["1500\u20BD", "invalid"],
  ["1500 руб", "invalid"],
  ["$1500", "invalid"],
  ["1e3", "invalid"],
  ["Infinity", "invalid"],
  ["\uFF11\uFF15\uFF10\uFF10", "invalid"],
  ["1.500\u20BD", "invalid"],
  ["1000000000,01", "range"],
  ["1000000001", "range"],
  ["90071992547409,91", "range"],
  ["90071992547410", "range"],
  ["9".repeat(400), "range"],
];

Deno.test("parseMoney reads a plain sum in minor units", () => {
  assertEquals(parseMoney("1500"), { ok: true, value: 150000 });
});

Deno.test("parseMoney reads an accepted sum in minor units", () => {
  for (const [input, value] of ACCEPTED) {
    assertEquals(parseMoney(input), { ok: true, value }, JSON.stringify(input));
  }
});

Deno.test("parseMoney rejects a sum with a named error", () => {
  for (const [input, kind] of REJECTED) {
    assertEquals(parseMoney(input), { ok: false, error: { kind } }, JSON.stringify(input));
  }
});
