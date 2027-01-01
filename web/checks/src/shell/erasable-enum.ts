// expect: tsgo TS1294
// expect: biome lint/style/noEnum
// erasableSyntaxOnly: `enum` emits code; use a union of string literals.
export enum Kind {
  Visit,
  Payment,
}
