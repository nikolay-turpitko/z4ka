// expect: projcheck bind-imports
// The bind library imports nothing outside its folder: it is to be extractable.
import { one } from "../shell/helper-types.ts";

export const two = one + 1;
