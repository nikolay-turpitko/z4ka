// expect: biome lint/suspicious/noTsIgnore
// expect: projcheck no-suppression
export function f(): number {
  // @ts-ignore
  return "x";
}
