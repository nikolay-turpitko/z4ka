// The part of the Deno API that tests use, so tsgo can check *_test.ts without
// Deno's own type library. Product code must not use Deno (Biome
// noRestrictedGlobals outside *_test.ts and src/testing/).
declare const Deno: {
  test(name: string, fn: () => void | Promise<void>): void;
};
