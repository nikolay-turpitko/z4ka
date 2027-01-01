// The text size: Beer CSS scales everything from --size on
// <html> and sets body text at 0.875 of it, so a class there moves the text,
// the buttons, the fields and the spacing at once. The master picks one of
// three in the settings: «Крупный» (18 px text, the default, no class),
// «Средний» (16 px) or «Мелкий» (15 px). The choice is kept across starts in
// the page's localStorage, like the theme: it is a setting of this device, and
// it is read synchronously before the first paint.
// The memory, the radio and the class are the common parts of an appearance
// axis (src/shell/look.ts).
import type { ActionContext } from "../bind/bind.ts";
import {
  FORGETFUL,
  type LookAxis,
  localLookMemory,
  lookControl,
  markLookChoice,
  parseLookChoice,
} from "./look.ts";

export type SizeChoice = "large" | "medium" | "small";

// setSize is synchronous: a test calls it without awaiting.
export type SizeControl = {
  readonly actions: { readonly setSize: (ctx: ActionContext) => void };
  // The choice in force.
  choice(): SizeChoice;
};

// Where the choice is kept; load gives what save was given, or null.
export type SizeMemory = {
  load(): string | null;
  save(choice: SizeChoice): void;
};

export const SIZE_KEY = "z4ka.size";

const SIZE_AXIS: LookAxis<SizeChoice> = {
  name: "size",
  action: "setSize",
  choices: ["large", "medium", "small"],
  fallback: "large",
  classes: { large: null, medium: "size-medium", small: "size-small" },
};

// The choice in a Storage (localStorage). A Storage that throws (blocked by
// the browser's settings) keeps nothing: the size still works for the session.
export function localSizeMemory(
  storage: Pick<Storage, "getItem" | "setItem">,
  key = SIZE_KEY,
): SizeMemory {
  const memory = localLookMemory(storage, key);
  return {
    load: () => memory.load(),
    save: (choice) => memory.save(choice),
  };
}

// Checks the settings radio of this choice (the markup checks «Крупный»; a
// kept choice may be another).
export function markSizeChoice(root: ParentNode, choice: SizeChoice): void {
  markLookChoice(root, "size", choice);
}

// An unknown value (an older page, a typo) is «Крупный».
export function parseSizeChoice(raw: string): SizeChoice | null {
  return parseLookChoice(SIZE_AXIS, raw);
}

// Sets the class on <html> at once; «Крупный» is no class at all.
export function sizeControl(root: HTMLElement, memory: SizeMemory = FORGETFUL): SizeControl {
  const look = lookControl(root, SIZE_AXIS, memory);
  return {
    actions: { setSize: (ctx) => look.set(ctx) },
    choice: () => look.choice(),
  };
}
