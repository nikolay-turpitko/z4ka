// Free text from the master: alias (one line, non-empty) and notes (multi-line).
import { assertEquals } from "../testing/assert.ts";
import type { Result } from "./result.ts";
import { checkAlias, checkNotes, normalizeNewlines, type TextError, textCounter } from "./text.ts";

function kindOf(result: Result<string, TextError>): string {
  return result.ok ? "ok" : result.error.kind;
}

function atOf(result: Result<string, TextError>): number {
  return result.ok ? -1 : result.error.at;
}

// One example per kind; boundaries of every rejected range are included.
const rejected: ReadonlyArray<readonly [string, string, string]> = [
  ["NUL, lowest C0", "\u0000", "control"],
  ["US, highest C0", "\u001F", "control"],
  ["DEL", "\u007F", "control"],
  ["PAD, lowest C1", "\u0080", "control"],
  ["APC, highest C1", "\u009F", "control"],
  ["LRE, lowest bidi", "\u202A", "bidi"],
  ["RLO, highest bidi", "\u202E", "bidi"],
  ["LRI, lowest isolate", "\u2066", "bidi"],
  ["PDI, highest isolate", "\u2069", "bidi"],
  ["LINE SEPARATOR", "\u2028", "separator"],
  ["PARAGRAPH SEPARATOR", "\u2029", "separator"],
  ["high lone surrogate", "\uD800", "surrogate"],
  ["low lone surrogate", "\uDFFF", "surrogate"],
  ["noncharacter FDD0", "\uFDD0", "noncharacter"],
  ["noncharacter FDEF", "\uFDEF", "noncharacter"],
  ["noncharacter FFFE", "\uFFFE", "noncharacter"],
  ["noncharacter on second plane", "\u{1FFFE}", "noncharacter"],
  ["noncharacter 1FFFF", "\u{1FFFF}", "noncharacter"],
  ["noncharacter on last plane", "\u{10FFFF}", "noncharacter"],
];

for (const [name, input, kind] of rejected) {
  Deno.test(`alias rejected: ${name}`, () => {
    assertEquals(kindOf(checkAlias(input)), kind);
  });
  Deno.test(`notes rejected: ${name}`, () => {
    assertEquals(kindOf(checkNotes(input)), kind);
  });
  Deno.test(`alias rejected inside text: ${name}`, () => {
    assertEquals(kindOf(checkAlias(`a${input}b`)), kind);
  });
}

const rejectedAlias: ReadonlyArray<readonly [string, string, string]> = [
  ["empty", "", "empty"],
  ["spaces only", "   ", "empty"],
  ["newline only is blank", "\n", "empty"],
  ["tab only is blank", "\t", "empty"],
  ["newline inside", "a\nb", "newline"],
  ["tab inside", "a\tb", "newline"],
];

for (const [name, input, kind] of rejectedAlias) {
  Deno.test(`alias rejected: ${name}`, () => {
    assertEquals(kindOf(checkAlias(input)), kind);
  });
}

// Notes may be empty and may hold newline and tab; other C0 stays rejected.
const allowedNotes: ReadonlyArray<readonly [string, string]> = [
  ["empty", ""],
  ["cyrillic", "Тянет спину после становой"],
  ["two lines and a tab", "строка\nвторая\tтаб"],
  ["emoji with ZWJ and variation selector", "\u{1F3CB}\uFE0F\u200D\u2640\uFE0F"],
  ["family emoji", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}"],
];

for (const [name, input] of allowedNotes) {
  Deno.test(`notes accepted: ${name}`, () => {
    const result = checkNotes(input);
    assertEquals(result.ok ? result.value : `error ${kindOf(result)}`, input);
  });
}

const allowedAlias: ReadonlyArray<readonly [string, string]> = [
  ["cyrillic", "Мощный лев"],
  ["spaces inside", "Гибкий как Каа"],
  ["emoji with ZWJ", "\u{1F3CB}\uFE0F\u200D\u2640\uFE0F"],
  ["single leading space", " кот"],
];

for (const [name, input] of allowedAlias) {
  Deno.test(`alias accepted: ${name}`, () => {
    const result = checkAlias(input);
    assertEquals(result.ok ? result.value : `error ${kindOf(result)}`, input);
  });
}

Deno.test("notes reject C0 other than newline and tab", () => {
  assertEquals(kindOf(checkNotes("a\u0001b")), "control");
});

// `at` counts code points, not UTF-16 units: the emoji is one point, two units.
Deno.test("position: at the beginning", () => {
  assertEquals(atOf(checkAlias("\u0000abc")), 0);
});

Deno.test("position: empty field at the beginning", () => {
  assertEquals(atOf(checkAlias("  ")), 0);
});

Deno.test("position: in the middle, after an emoji of two UTF-16 units", () => {
  assertEquals("\u{1F3CB}".length, 2);
  assertEquals(atOf(checkAlias("\u{1F3CB}\u0000x")), 1);
});

Deno.test("position: at the end", () => {
  assertEquals(atOf(checkNotes("abc\u2028")), 3);
});

Deno.test("normalizeNewlines: CR LF and lone CR become LF", () => {
  assertEquals(normalizeNewlines("a\r\nb\rc\nd"), "a\nb\nc\nd");
});

Deno.test("normalizeNewlines: nothing to change", () => {
  assertEquals(normalizeNewlines("a\nb"), "a\nb");
});

Deno.test("normalizeNewlines: two lone CRs both become LF", () => {
  assertEquals(normalizeNewlines("a\rb\rc"), "a\nb\nc");
});

Deno.test("checkAlias rejects a 65th code point", () => {
  assertEquals(checkAlias("а".repeat(65)), {
    ok: false,
    error: { kind: "too_long", at: 64 },
  });
});

Deno.test("checkAlias accepts exactly 64 code points", () => {
  assertEquals(checkAlias("а".repeat(64)), { ok: true, value: "а".repeat(64) });
});

Deno.test("checkNotes accepts exactly 2000 code points", () => {
  assertEquals(checkNotes("а".repeat(2000)), { ok: true, value: "а".repeat(2000) });
});

Deno.test("checkNotes rejects a 2001st code point", () => {
  assertEquals(checkNotes("а".repeat(2001)), {
    ok: false,
    error: { kind: "too_long", at: 2000 },
  });
});

Deno.test("length counts code points, not UTF-16 units: 64 thumbs-up with a skin tone", () => {
  const emoji = "\u{1F44D}\u{1F3FD}";
  assertEquals(emoji.length, 4);
  assertEquals(checkAlias(emoji.repeat(64)), {
    ok: false,
    error: { kind: "too_long", at: 64 },
  });
});

Deno.test("length counts code points: 32 thumbs-up with a skin tone are 64 points", () => {
  const text = "\u{1F44D}\u{1F3FD}".repeat(32);
  assertEquals(text.length, 128);
  assertEquals(checkAlias(text), { ok: true, value: text });
});

Deno.test("position: control before the limit is reported first", () => {
  assertEquals(checkAlias("а".repeat(10) + "\u0007" + "а".repeat(89)), {
    ok: false,
    error: { kind: "control", at: 10 },
  });
});

Deno.test("position: control after the limit loses to too_long", () => {
  assertEquals(checkAlias("а".repeat(70) + "\u0007" + "а".repeat(29)), {
    ok: false,
    error: { kind: "too_long", at: 64 },
  });
});

Deno.test("spaces: 65 are too_long, 3 are empty", () => {
  assertEquals(checkAlias(" ".repeat(65)), {
    ok: false,
    error: { kind: "too_long", at: 64 },
  });
  assertEquals(checkAlias("   "), { ok: false, error: { kind: "empty", at: 0 } });
});

Deno.test("notes: 2000 points with newlines are accepted, one more is too_long", () => {
  const text = "а\n".repeat(1000);
  assertEquals(checkNotes(text), { ok: true, value: text });
  assertEquals(checkNotes(text + "а"), {
    ok: false,
    error: { kind: "too_long", at: 2000 },
  });
});

Deno.test("textCounter: alias is hidden until 58 of 64 points", () => {
  assertEquals(textCounter("а".repeat(57), 64), null);
  assertEquals(textCounter("а".repeat(58), 64), 58);
  assertEquals(textCounter("а".repeat(64), 64), 64);
  assertEquals(textCounter("а".repeat(70), 64), 70);
});

Deno.test("textCounter: notes appear at 1800 of 2000", () => {
  assertEquals(textCounter("а".repeat(1799), 2000), null);
  assertEquals(textCounter("а".repeat(1800), 2000), 1800);
});

Deno.test("textCounter: empty text is hidden, and emoji counts as one point", () => {
  assertEquals(textCounter("", 64), null);
  const text = "\u{1F44D}".repeat(29) + "а".repeat(29);
  assertEquals(text.length, 87);
  assertEquals(textCounter(text, 64), 58);
});
