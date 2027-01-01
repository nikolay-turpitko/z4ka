// expect: projcheck domain-imports
// The domain imports only the domain: no shell, no storage, no packages.
import { one } from "../shell/helper-types.ts";

export const two = one + 1;
