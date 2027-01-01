// expect: tsgo TS2820
// A catalog key in shell code is a CatalogKey, generated from the catalog
// (src/i18n/keys.gen.ts, `go-task gen`): a key the catalog lacks does not
// compile.
import type { CatalogErrors } from "../../../src/shell/i18n.ts";

export const errors: CatalogErrors = { client: "lessonNew.error.clinet" };
