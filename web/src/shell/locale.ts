// The initial workspace language: device languages in order, the first with a
// catalog wins, else English when it is there, else Russian.
// Pure: the caller reads navigator.languages.

const ENGLISH = "en";
const RUSSIAN = "ru";

// A BCP 47 tag names its language by the part before the first hyphen, lower
// case: "kk-Cyrl-KZ" is "kk". Any other separator is not a tag separator.
export function initialLocale(languages: readonly string[], catalogs: readonly string[]): string {
  for (const language of languages) {
    const tag = language.split("-")[0]?.toLowerCase() ?? "";
    if (catalogs.includes(tag)) {
      return tag;
    }
  }
  return catalogs.includes(ENGLISH) ? ENGLISH : RUSSIAN;
}
