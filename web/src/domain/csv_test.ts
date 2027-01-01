// One CSV field: formula guard, then RFC 4180 quoting.
import { assertEquals } from "../testing/assert.ts";
import { csvField } from "./csv.ts";

const cases: ReadonlyArray<readonly [string, string, string]> = [
  ["formula equals", "=1+1", "'=1+1"],
  ["formula plus, phone-like", "+7 999 123-45-67", "'+7 999 123-45-67"],
  ["formula minus", "-5", "'-5"],
  ["formula at", "@SUM(A1)", "'@SUM(A1)"],
  ["formula tab", "\t=x", "'\t=x"],
  ["formula CR", "\r1", '"\'\r1"'],
  ["comma", "a,b", '"a,b"'],
  ["semicolon", "a;b", '"a;b"'],
  ["double quotes", 'он сказал "да"', '"он сказал ""да"""'],
  ["multi-line note", "первая\nвторая", '"первая\nвторая"'],
  ["formula with comma and quotes", '=a,"b"', '"\'=a,""b"""'],
  ["plain cyrillic", "Мощный лев", "Мощный лев"],
  ["apostrophe in the middle is kept", "a'b", "a'b"],
  ["empty", "", ""],
];

for (const [name, input, expected] of cases) {
  Deno.test(`csv field: ${name}`, () => {
    assertEquals(csvField(input), expected);
  });
}
