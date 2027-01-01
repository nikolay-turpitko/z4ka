// Parsing a typed sum of money: a string from a form field to minor units or a
// named error. The signs it takes are listed below; the result
// goes through `money`; nothing is rounded or guessed.
import { MAX_SUM, type Money, money } from "./money.brand.ts";
import { err, ok, type Result } from "./result.ts";

export type MoneyInputError =
  | { readonly kind: "empty" }
  | { readonly kind: "invalid" }
  | { readonly kind: "ambiguous" }
  | { readonly kind: "range" };

// Grouping signs between digits: space, no-break space, narrow no-break space,
// apostrophe and right single quotation mark.
const INTEGER = String.raw`[0-9](?:[0-9]|[ '\u00A0\u202F\u2019][0-9])*`;
// The whole input: digits with optional grouping, then an optional fraction
// after one comma or dot.
const FORM = new RegExp(String.raw`^(${INTEGER})(?:[.,]([0-9]+))?$`);
// Every grouping sign of the integer part.
const GROUPING = /[ '\u00A0\u202F\u2019]/g;

export function parseMoney(text: string): Result<Money, MoneyInputError> {
  const trimmed = text.trim();
  if (trimmed === "") {
    return err({ kind: "empty" });
  }
  const form = FORM.exec(trimmed);
  if (form === null) {
    return err({ kind: "invalid" });
  }
  const digits = (form[1] ?? "").replaceAll(GROUPING, "");
  const fraction = form[2] ?? "";
  if (fraction.length >= 3) {
    return err({ kind: "ambiguous" });
  }
  const minor = Number(digits + fraction.padEnd(2, "0"));
  const result = money(minor);
  return result.ok && result.value <= MAX_SUM ? ok(result.value) : err({ kind: "range" });
}
