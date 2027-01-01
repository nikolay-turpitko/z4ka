// The view is plain immutable data built by the application: plain objects,
// arrays, strings, finite numbers, booleans and null. Here a path is looked up
// in it and a value is checked against what an attribute expects. Nothing is
// coerced by truthiness: a flag is a boolean, text is a string or a number
// (README, rules 3 and 6).

import type { Path } from "./name.ts";
import { fail, ok, type Result } from "./result.ts";

export type Lookup =
  | { readonly present: true; readonly value: unknown }
  | { readonly present: false };

// lookup walks own fields of plain objects. A missing last name is absence
// (data-attr removes the attribute on it, other attributes refuse it); a way
// that breaks before the last name is an error.
export function lookup(view: unknown, path: Path): Result<Lookup> {
  let at: unknown = view;
  for (const [i, part] of path.entries()) {
    if (!isPlainObject(at)) {
      const where = i === 0 ? "the view" : `"${path.slice(0, i).join(".")}"`;
      return fail(`"${path.join(".")}": ${where} is not a plain object`);
    }
    if (!Object.hasOwn(at, part)) {
      if (i === path.length - 1) {
        return ok({ present: false });
      }
      return fail(`"${path.join(".")}": no field "${path.slice(0, i + 1).join(".")}"`);
    }
    at = Reflect.get(at, part);
  }
  return ok({ present: true, value: at });
}

export function asText(value: unknown): Result<string> {
  if (typeof value === "string") {
    return ok(value);
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return ok(String(value));
  }
  return fail(`text must be a string or a finite number, got ${describe(value)}`);
}

export function asFlag(value: unknown): Result<boolean> {
  return typeof value === "boolean"
    ? ok(value)
    : fail(`a flag must be a boolean, got ${describe(value)}`);
}

// asAttr: the attribute value to set, or null to remove the attribute.
export function asAttr(found: Lookup): Result<string | null> {
  if (!found.present) {
    return ok(null);
  }
  const { value } = found;
  if (value === true) {
    return ok("");
  }
  if (value === false || value === null) {
    return ok(null);
  }
  const text = asText(value);
  return text.ok
    ? text
    : fail(`an attribute takes a string, a number, a boolean or null, got ${describe(value)}`);
}

export function asKey(value: unknown): Result<string> {
  const text = asText(value);
  return text.ok ? text : fail(`a list key must be a string or a number, got ${describe(value)}`);
}

export function asList(value: unknown): Result<readonly unknown[]> {
  return Array.isArray(value) ? ok(value) : fail(`a list must be an array, got ${describe(value)}`);
}

function isPlainObject(x: unknown): x is object {
  if (typeof x !== "object" || x === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

function describe(value: unknown): string {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "an array";
  }
  if (typeof value === "number") {
    return String(value);
  }
  return typeof value;
}
