// Free text from the master: alias (one line, non-empty) and notes (multi-line).
// The text is checked, never silently cleaned: either the same text or the
// first violation with its code point index.
// The length limit is counted in code points, not UTF-16 units.

import { err, ok, type Result } from "./result.ts";

export type TextErrorKind =
  | "empty"
  | "control"
  | "bidi"
  | "separator"
  | "surrogate"
  | "noncharacter"
  | "newline"
  | "too_long";

export type TextError = { readonly kind: TextErrorKind; readonly at: number };

export const ALIAS_MAX = 64;
export const NOTES_MAX = 2000;

const BLANK = /^\s*$/u;

// Kind of the first violation at this code point, or null when it is allowed.
function violation(cp: number, multiline: boolean): TextErrorKind | null {
  // Lone surrogates: a valid pair is read by `for...of` as one code point
  // above U+FFFF, so a value in this range here has no pair.
  if (cp >= 0xd800 && cp <= 0xdfff) {
    return "surrogate";
  }
  // Newline and tab are allowed only in a multi-line field.
  if (cp === 0x0a || cp === 0x09) {
    return multiline ? null : "newline";
  }
  if ((cp >= 0x00 && cp <= 0x1f) || cp === 0x7f) {
    return "control";
  }
  if (cp >= 0x80 && cp <= 0x9f) {
    return "control";
  }
  if ((cp >= 0x202a && cp <= 0x202e) || (cp >= 0x2066 && cp <= 0x2069)) {
    return "bidi";
  }
  if (cp === 0x2028 || cp === 0x2029) {
    return "separator";
  }
  if ((cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xffff) === 0xfffe || (cp & 0xffff) === 0xffff) {
    return "noncharacter";
  }
  return null;
}

// `at` is the index of the code point, not the UTF-16 unit. Violations are
// reported left to right: a violation at an earlier code point wins over the
// limit, and the first code point beyond `max` is `too_long`.
function checkText(s: string, multiline: boolean, max: number): Result<string, TextError> {
  let at = 0;
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp === undefined) {
      throw new Error("for...of yielded an empty string");
    }
    const kind = violation(cp, multiline);
    if (kind !== null) {
      return err({ kind, at });
    }
    if (at === max) {
      return err({ kind: "too_long", at });
    }
    at += 1;
  }
  return ok(s);
}

export function checkAlias(s: string): Result<string, TextError> {
  const text = checkText(s, false, ALIAS_MAX);
  // A forbidden separator is reported as such even though `\s` matches it; a
  // blank field of spaces, tabs or a newline is "empty", not "newline".
  if (!text.ok && text.error.kind !== "newline") {
    return text;
  }
  if (BLANK.test(s)) {
    return err({ kind: "empty", at: 0 });
  }
  return text;
}

export function checkNotes(s: string): Result<string, TextError> {
  return checkText(s, true, NOTES_MAX);
}

// The live counter appears only when a tenth of the limit or less is left;
// above the limit it keeps counting. Counts code points.
export function textCounter(s: string, max: number): number | null {
  let used = 0;
  for (const _ch of s) {
    used += 1;
  }
  return max - used <= max / 10 ? used : null;
}

// The only input normalization: CR LF and a lone CR become LF. Checked text is
// not normalized by itself; this runs on paste.
export function normalizeNewlines(s: string): string {
  return s.replaceAll("\r\n", "\n").replaceAll("\r", "\n");
}
