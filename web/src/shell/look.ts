// The common part of an appearance axis: the choice kept across
// starts in the page's localStorage, the settings radio marked at the start,
// the class on <html> taken from the axis's set. The text size (src/shell/
// size.ts) and the density (src/shell/density.ts) are two axes of this; the
// theme keeps its own module, as it also follows the device.
import type { ActionContext } from "../bind/bind.ts";

// Where the choice is kept; load gives what save was given, or null.
export type LookMemory = {
  load(): string | null;
  save(choice: string): void;
};

// One axis: the name of its action argument and action, its choices, the
// default, and the class of each choice on <html> (null: no class).
export type LookAxis<C extends string> = {
  readonly name: string;
  readonly action: string;
  readonly choices: readonly C[];
  readonly fallback: C;
  readonly classes: Readonly<Record<C, string | null>>;
};

export type LookControl<C extends string> = {
  // set is synchronous: an action of the settings, data-arg-<name> is the choice.
  set(ctx: ActionContext): void;
  // The choice in force.
  choice(): C;
};

export const FORGETFUL: LookMemory = { load: () => null, save: () => undefined };

// The choice in a Storage (localStorage). A Storage that throws (blocked by
// the browser's settings) keeps nothing: the axis still works for the session.
export function localLookMemory(
  storage: Pick<Storage, "getItem" | "setItem">,
  key: string,
): LookMemory {
  return {
    load() {
      try {
        return storage.getItem(key);
      } catch {
        return null;
      }
    },
    save(choice) {
      try {
        storage.setItem(key, choice);
      } catch {
        // Nothing kept: the next start is the default.
      }
    },
  };
}

// Checks the settings radio of this choice (the markup checks the default; a
// kept choice may be another).
export function markLookChoice(root: ParentNode, name: string, choice: string): void {
  for (const radio of root.querySelectorAll<HTMLInputElement>(
    `input[type="radio"][name="${name}"]`,
  )) {
    radio.checked = radio.value === choice;
  }
}

// An unknown value (an older page, a typo) is null.
export function parseLookChoice<C extends string>(axis: LookAxis<C>, raw: string): C | null {
  for (const choice of axis.choices) {
    if (choice === raw) {
      return choice;
    }
  }
  return null;
}

// Sets the class of the axis on <html> at once; the default has no class.
export function lookControl<C extends string>(
  root: HTMLElement,
  axis: LookAxis<C>,
  memory: LookMemory = FORGETFUL,
): LookControl<C> {
  let choice: C = parseLookChoice(axis, memory.load() ?? "") ?? axis.fallback;
  const apply = () => {
    for (const cls of Object.values<string | null>(axis.classes)) {
      if (cls !== null) {
        root.classList.remove(cls);
      }
    }
    const cls = axis.classes[choice];
    if (cls !== null) {
      root.classList.add(cls);
    }
  };
  apply();

  function set(ctx: ActionContext): void {
    const next = parseLookChoice(axis, ctx.args[axis.name] ?? "");
    if (next === null) {
      throw new Error(
        `${axis.action}: unknown ${axis.name} ${JSON.stringify(ctx.args[axis.name])}`,
      );
    }
    choice = next;
    memory.save(next);
    apply();
  }

  return { set, choice: () => choice };
}
