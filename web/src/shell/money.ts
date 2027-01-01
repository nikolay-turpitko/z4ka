// Money as the master reads it: the sum in the locale of the page and the
// currency of the workspace.
import type { Money } from "../domain/money.brand.ts";

// The currency of the workspace, provisional («пока так»): one market, no
// setting yet.
export const CURRENCY = "RUB";

// Above |minor| = 2^52 (45 trillion major units) the two-digit output may be a
// kopeck off the exact decimal value.
export function formatMoney(sum: Money, currency: string, locale: string): string {
  const digits = sum % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
    signDisplay: "negative",
  }).format(sum / 100);
}

// A sum as a form field shows it for editing: digits without grouping, the
// minor units after a comma when there are any («6000», «6000,50»). parseMoney
// reads it back. A field never shows a negative sum.
export function moneyField(sum: Money): string {
  if (sum < 0) {
    throw new Error("moneyField: a negative sum");
  }
  const minor = sum % 100;
  const major = (sum - minor) / 100;
  return minor === 0 ? String(major) : `${major},${String(minor).padStart(2, "0")}`;
}
