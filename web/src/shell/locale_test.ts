// The initial workspace language: the first device language with a catalog,
// else English when it is there, else Russian.
import { assertEquals } from "../testing/assert.ts";
import { initialLocale } from "./locale.ts";

Deno.test("initialLocale takes the first device language with a catalog", () => {
  const cases: readonly (readonly [readonly string[], readonly string[], string])[] = [
    [["ru-RU"], ["ru"], "ru"],
    [["de-DE", "ru-RU"], ["ru", "en"], "ru"],
    [["en-US", "ru-RU"], ["ru", "en"], "en"],
    [["de-DE", "fr"], ["ru", "en"], "en"],
    [["de-DE"], ["ru"], "ru"],
    [[], ["ru"], "ru"],
    [[], ["ru", "en"], "en"],
    [["RU"], ["ru", "en"], "ru"],
    [["kk-Cyrl-KZ"], ["ru", "kk"], "kk"],
    [["sah-RU", "ru"], ["ru", "sah"], "sah"],
    [["sa"], ["ru", "sah"], "ru"],
    [["ru_RU"], ["ru", "en"], "en"],
    [["", "*"], ["ru"], "ru"],
    [["", "*", "kk"], ["ru", "en", "kk"], "kk"],
  ];
  for (const [languages, catalogs, expected] of cases) {
    assertEquals(
      initialLocale(languages, catalogs),
      expected,
      JSON.stringify({ languages, catalogs, expected }),
    );
  }
});
