// expect: tsgo TS1294
// expect: biome lint/style/noNamespace
// erasableSyntaxOnly: a value `namespace` emits code; use a module.
export namespace Money {
  export const zero = 0;
}
