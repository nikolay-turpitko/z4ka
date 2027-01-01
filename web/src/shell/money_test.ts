// Money as the master reads it: the sum in the locale of the page and the
// currency of the workspace.
import { type Money, money } from "../domain/money.brand.ts";
import { parseMoney } from "../domain/money_input.ts";
import { assertEquals } from "../testing/assert.ts";
import { formatMoney, moneyField } from "./money.ts";

function m(minor: number): Money {
  const r = money(minor);
  if (!r.ok) {
    throw new Error(`money(${minor}) rejected`);
  }
  return r.value;
}

Deno.test("formatMoney shows a whole sum without kopecks", () => {
  assertEquals(formatMoney(m(1_000_000), "RUB", "ru"), "10\u00A0000\u00A0₽");
});

Deno.test("formatMoney: kopecks, signs, currencies and locales", () => {
  const cases: readonly (readonly [number, string, string, string])[] = [
    [333_334, "RUB", "ru", "3\u00A0333,34\u00A0₽"],
    [5, "RUB", "ru", "0,05\u00A0₽"],
    [101, "RUB", "ru", "1,01\u00A0₽"],
    [-150, "RUB", "ru", "-1,50\u00A0₽"],
    [-100, "RUB", "ru", "-1\u00A0₽"],
    [0, "RUB", "ru", "0\u00A0₽"],
    [-0, "RUB", "ru", "0\u00A0₽"],
    [500_000, "KZT", "ru", "5\u00A0000\u00A0₸"],
    [123_456_789, "BYN", "ru", "1\u00A0234\u00A0567,89\u00A0р."],
    [4_503_599_627_370_495, "RUB", "ru", "45\u00A0035\u00A0996\u00A0273\u00A0704,95\u00A0₽"],
    [1_000_000, "RUB", "en", "₽10,000"],
  ];
  for (const [minor, currency, locale, expected] of cases) {
    assertEquals(formatMoney(m(minor), currency, locale), expected);
  }
});

Deno.test("formatMoney rejects an unknown currency code", () => {
  try {
    formatMoney(m(100), "XX", "ru");
  } catch (e) {
    assertEquals(e instanceof RangeError, true);
    return;
  }
  throw new Error("formatMoney accepted an unknown currency code");
});

Deno.test("moneyField: digits without grouping, kopecks after a comma, read back as typed", () => {
  const cases: readonly (readonly [number, string])[] = [
    [600_000, "6000"],
    [600_050, "6000,50"],
    [5, "0,05"],
    [0, "0"],
    [100_000_000_000, "1000000000"],
  ];
  for (const [minor, text] of cases) {
    assertEquals(moneyField(m(minor)), text, String(minor));
    assertEquals(parseMoney(text), { ok: true, value: minor }, text);
  }
});
