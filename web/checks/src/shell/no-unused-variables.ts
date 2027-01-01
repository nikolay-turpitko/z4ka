// expect: biome lint/correctness/noUnusedVariables
// Unused code is an error, not a warning.
export function f(): number {
  const unused = 2;
  return 1;
}
