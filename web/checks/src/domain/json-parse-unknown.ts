// expect: tsgo TS2571
// JSON.parse returns `unknown` (src/lib-strict.d.ts), not `any`: the value is
// validated before use.
export function clientName(text: string): string {
  return JSON.parse(text).name;
}
