// expect: biome lint/correctness/useImportExtensions
// ".js" for a ".ts" file resolves in tsgo and esbuild but not in Deno.
import { one } from "./helper-types.js";

export const two = one + 1;
