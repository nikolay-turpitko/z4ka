// expect: biome lint/suspicious/noExplicitAny
// No `any`: at a boundary take `unknown` and validate.
export function parse(text: string): any {
  return JSON.parse(text);
}
