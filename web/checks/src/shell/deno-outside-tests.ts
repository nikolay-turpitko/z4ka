// expect: biome lint/style/noRestrictedGlobals
// Deno is the test runner, not a product API.
export function env(): string | undefined {
  return Deno.env.get("HOME");
}
