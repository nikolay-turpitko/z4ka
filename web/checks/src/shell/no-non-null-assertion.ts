// expect: biome lint/style/noNonNullAssertion
// No `!`: check for null/undefined and handle it.
export function head(xs: readonly string[]): string {
  return xs[0]!;
}
