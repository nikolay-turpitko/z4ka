// expect: tsgo TS2532
// noUncheckedIndexedAccess: xs[0] is `number | undefined`, not `number`.
export function first(xs: readonly number[]): string {
  return xs[0].toFixed(0);
}
