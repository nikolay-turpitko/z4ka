// expect: tsgo TS1484
// verbatimModuleSyntax: a type-only import is written `import type`, so the
// import survives type erasure exactly as written.
import { Pair } from "./helper-types.ts";

export const pair: Pair = { a: 1, b: 2 };
