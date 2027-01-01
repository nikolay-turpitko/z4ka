// One value as a CSV field: safe for Excel and LibreOffice (formula guard) and
// per RFC 4180 (quoting). Building whole rows and files is a separate task.

const FORMULA_STARTS = ["=", "+", "-", "@", "\t", "\r"];

function startsFormula(value: string): boolean {
  return FORMULA_STARTS.some((start) => value.startsWith(start));
}

function needsQuotes(value: string): boolean {
  return (
    value.includes('"') ||
    value.includes(",") ||
    value.includes(";") ||
    value.includes("\r") ||
    value.includes("\n")
  );
}

export function csvField(value: string): string {
  // Only the first character matters: a formula guard, not a cleanup.
  const guarded = startsFormula(value) ? `'${value}` : value;
  if (needsQuotes(guarded)) {
    return `"${guarded.replaceAll('"', '""')}"`;
  }
  return guarded;
}
