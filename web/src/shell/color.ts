// The colour: the fourth axis of the look beside the theme, the
// text size and the density. «Фиолетовый» is the default, no class on <html>:
// static/palette.css puts its variables on :root. «Зелёный» puts color-green
// and «Оранжевый» color-orange there, each palette in the light and the dark
// theme. The choice is kept across starts in the page's localStorage; the
// memory, the radio and the class are the common parts of an axis
// (src/shell/look.ts).
import type { ActionContext } from "../bind/bind.ts";
import {
  FORGETFUL,
  type LookAxis,
  type LookMemory,
  localLookMemory,
  lookControl,
  markLookChoice,
  parseLookChoice,
} from "./look.ts";

export type ColorChoice = "purple" | "green" | "orange";

// setColor is synchronous: a test calls it without awaiting.
export type ColorControl = {
  readonly actions: { readonly setColor: (ctx: ActionContext) => void };
  // The choice in force.
  choice(): ColorChoice;
};

// Where the choice is kept; load gives what save was given, or null.
export type ColorMemory = LookMemory;

export const COLOR_KEY = "z4ka.color";

const COLOR_AXIS: LookAxis<ColorChoice> = {
  name: "color",
  action: "setColor",
  choices: ["purple", "green", "orange"],
  fallback: "purple",
  classes: { purple: null, green: "color-green", orange: "color-orange" },
};

// The choice in a Storage (localStorage). A Storage that throws (blocked by
// the browser's settings) keeps nothing: the colour still works for the session.
export function localColorMemory(
  storage: Pick<Storage, "getItem" | "setItem">,
  key = COLOR_KEY,
): ColorMemory {
  return localLookMemory(storage, key);
}

// Checks the settings radio of this choice (the markup checks «Фиолетовый»; a
// kept choice may be another).
export function markColorChoice(root: ParentNode, choice: ColorChoice): void {
  markLookChoice(root, "color", choice);
}

// An unknown value (an older page, a typo) is «Фиолетовый».
export function parseColorChoice(raw: string): ColorChoice | null {
  return parseLookChoice(COLOR_AXIS, raw);
}

// Sets the class on <html> at once; «Фиолетовый» is no class at all.
export function colorControl(root: HTMLElement, memory: ColorMemory = FORGETFUL): ColorControl {
  const look = lookControl(root, COLOR_AXIS, memory);
  return {
    actions: { setColor: (ctx) => look.set(ctx) },
    choice: () => look.choice(),
  };
}
