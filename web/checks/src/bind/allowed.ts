// expect: pass
// The library imports its own files; nothing else is needed for that.
import { two } from "./import-outside.ts";

export const three = two + 1;
