// expect: tsgo TS4111
// noPropertyAccessFromIndexSignature: dynamic keys are read with brackets,
// so a typo in a dotted name is not silently an index lookup.
export function count(counts: Record<string, number>): number | undefined {
  return counts.clients;
}
