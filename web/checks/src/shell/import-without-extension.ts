// expect: biome lint/correctness/useImportExtensions
// Relative imports carry the real ".ts" extension (Deno requires it; tsgo and
// esbuild accept it). See README.md, "Импорты".
import { one } from "./helper-types";

export const two = one + 1;
