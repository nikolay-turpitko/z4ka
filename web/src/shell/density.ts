// The density: the second axis of the look beside the text
// size. «Обычная» is the default, no class; «Компактная» puts
// density-compact on <html> and static/app.css shrinks the rows, the fields
// and the bottom bar at the same text, so more fits on the screen. The choice
// is kept across starts in the page's localStorage, like the theme and the
// size; the memory, the radio and the class are the common parts of an axis
// (src/shell/look.ts).
import type { ActionContext } from "../bind/bind.ts";
import {
  FORGETFUL,
  type LookAxis,
  type LookMemory,
  lookControl,
  markLookChoice,
  parseLookChoice,
} from "./look.ts";

export type DensityChoice = "normal" | "compact";

// setDensity is synchronous: a test calls it without awaiting.
export type DensityControl = {
  readonly actions: { readonly setDensity: (ctx: ActionContext) => void };
  // The choice in force.
  choice(): DensityChoice;
};

export const DENSITY_KEY = "z4ka.density";

const DENSITY_AXIS: LookAxis<DensityChoice> = {
  name: "density",
  action: "setDensity",
  choices: ["normal", "compact"],
  fallback: "normal",
  classes: { normal: null, compact: "density-compact" },
};

// Checks the settings radio of this choice (the markup checks «Обычная»; a
// kept choice may be another).
export function markDensityChoice(root: ParentNode, choice: DensityChoice): void {
  markLookChoice(root, "density", choice);
}

// An unknown value (an older page, a typo) is «Обычная».
export function parseDensityChoice(raw: string): DensityChoice | null {
  return parseLookChoice(DENSITY_AXIS, raw);
}

// Sets the class on <html> at once; «Обычная» is no class at all.
export function densityControl(root: HTMLElement, memory: LookMemory = FORGETFUL): DensityControl {
  const look = lookControl(root, DENSITY_AXIS, memory);
  return {
    actions: { setDensity: (ctx) => look.set(ctx) },
    choice: () => look.choice(),
  };
}
