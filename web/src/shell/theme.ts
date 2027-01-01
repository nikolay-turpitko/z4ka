// The colour theme: Beer CSS switches its colour variables (and
// static/palette.css its palette) on the class "dark" of <body>. The master
// picks one of three in the settings: as on the
// device (the default), light or dark. The choice is kept across starts in
// the page's localStorage, not in the journal's database: it is a setting of
// this device, the same in the example and in the master's own data, and it
// is read synchronously before the first paint.
import type { ActionContext } from "../bind/bind.ts";

export type ThemeChoice = "device" | "light" | "dark";

// The part of a MediaQueryList this module needs; a test passes its own.
export interface DarkQuery {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
}

// setTheme is synchronous: a test calls it without awaiting.
export type ThemeControl = {
  readonly actions: { readonly setTheme: (ctx: ActionContext) => void };
  // The choice in force.
  choice(): ThemeChoice;
};

// Where the choice is kept; load gives what save was given, or null.
export type ThemeMemory = {
  load(): string | null;
  save(choice: ThemeChoice): void;
};

export const THEME_KEY = "z4ka.theme";

const FORGETFUL: ThemeMemory = { load: () => null, save: () => undefined };

// The choice in a Storage (localStorage). A Storage that throws (blocked by
// the browser's settings) keeps nothing: the theme still works for the session.
export function localThemeMemory(
  storage: Pick<Storage, "getItem" | "setItem">,
  key = THEME_KEY,
): ThemeMemory {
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
        // Nothing kept: the next start is as on the device.
      }
    },
  };
}

// Checks the settings radio of this choice (the markup checks «как на
// устройстве»; a kept choice may be another).
export function markThemeChoice(root: ParentNode, choice: ThemeChoice): void {
  for (const radio of root.querySelectorAll<HTMLInputElement>(
    'input[type="radio"][name="theme"]',
  )) {
    radio.checked = radio.value === choice;
  }
}

export function parseThemeChoice(raw: string): ThemeChoice | null {
  switch (raw) {
    case "device":
    case "light":
    case "dark":
      return raw;
    default:
      return null;
  }
}

// Sets the class at once and follows the device while the choice is "device".
export function themeControl(
  body: HTMLElement,
  query: DarkQuery,
  memory: ThemeMemory = FORGETFUL,
): ThemeControl {
  let choice: ThemeChoice = parseThemeChoice(memory.load() ?? "") ?? "device";
  const apply = () => {
    const isDark = choice === "dark" || (choice === "device" && query.matches);
    // One of the two always: a body with neither is the blank page before the
    // code runs, painted as the device is (static/app.css).
    body.classList.toggle("dark", isDark);
    body.classList.toggle("light", !isDark);
  };
  apply();
  query.addEventListener("change", apply);

  // A theme radio of the settings: data-arg-theme is the choice.
  function setTheme(ctx: ActionContext): void {
    const next = parseThemeChoice(ctx.args["theme"] ?? "");
    if (next === null) {
      throw new Error(`setTheme: unknown theme ${JSON.stringify(ctx.args["theme"])}`);
    }
    choice = next;
    memory.save(next);
    apply();
  }

  return { actions: { setTheme }, choice: () => choice };
}
