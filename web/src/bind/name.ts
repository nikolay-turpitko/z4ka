// What an attribute may hold: a name, never an expression (README, rule 2).
// A path to a view field and a catalog key are names joined by dots; an
// action is one name, optionally after the event that triggers it.

import { fail, ok, type Result } from "./result.ts";

export type Path = readonly string[];
export type Action = { readonly event: string; readonly name: string };

const name = /^[A-Za-z_][A-Za-z0-9_]*$/;
const event = /^[a-z][a-z0-9]*$/;

export function parsePath(text: string): Result<Path> {
  const parts = text.split(".");
  if (!parts.every((p) => name.test(p))) {
    return fail(`"${text}" is not a path: names joined by dots, no indexes, operators or calls`);
  }
  return ok(parts);
}

export function parseName(text: string): Result<string> {
  return name.test(text) ? ok(text) : fail(`"${text}" is not a name`);
}

export function parseAction(text: string): Result<Action> {
  const parts = text.split(":");
  const [first, second] = parts;
  if (parts.length === 1 && first !== undefined && name.test(first)) {
    return ok({ event: "click", name: first });
  }
  if (parts.length === 2 && first !== undefined && second !== undefined) {
    if (event.test(first) && name.test(second)) {
      return ok({ event: first, name: second });
    }
  }
  return fail(`"${text}" is not an action: "name" or "event:name"`);
}
