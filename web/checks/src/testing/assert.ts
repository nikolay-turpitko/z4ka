// expect: pass
// Stand-in for src/testing/assert.ts so the import above resolves.
export function assertEquals(actual: unknown, expected: unknown): void {
  if (actual !== expected) {
    throw new Error("not equal");
  }
}
