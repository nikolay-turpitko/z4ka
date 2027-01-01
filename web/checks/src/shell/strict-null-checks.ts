// expect: tsgo TS18048
// strict (strictNullChecks): a possibly undefined value is not used unchecked.
export function size(s: string | undefined): number {
  return s.length;
}
