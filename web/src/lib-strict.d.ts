// Closes the implicit `any` of the standard library that Biome's noExplicitAny
// cannot see: these overloads come first (later interface declarations win
// overload order), so the result is `unknown` and must be validated.
// No any: JSON.parse is not trusted.
interface JSON {
  parse(text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown): unknown;
}
