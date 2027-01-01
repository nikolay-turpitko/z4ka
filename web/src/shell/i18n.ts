// The localization catalog the bind layer reads data-t keys from. Its file
// format is not chosen yet; for now a flat JSON object of key → text.

import type { CatalogKey } from "../i18n/keys.gen.ts";

export type { CatalogKey };

// Form field name → catalog key of its message: what a submit handler of the
// shell answers with. The keys come from the catalog (keys.gen.ts, made by
// `go-task gen`), so a key the catalog lacks does not compile; bind itself
// takes any string (FieldErrors), it does not know this catalog.
export type CatalogErrors = Readonly<Record<string, CatalogKey>>;

export type Catalog = ReadonlyMap<string, string>;

export function catalogOf(messages: Readonly<Record<string, string>>): Catalog {
  return new Map(Object.entries(messages));
}
