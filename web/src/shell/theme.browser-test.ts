import appCss from "../../static/app.css" with { type: "text" };
import beerCss from "../../static/vendor/beercss/beer.min.css" with { type: "text" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { throwsWith } from "../testing/dom.ts";
import {
  type DarkQuery,
  localThemeMemory,
  parseThemeChoice,
  type ThemeControl,
  type ThemeMemory,
  themeControl,
} from "./theme.ts";

// A stand-in for matchMedia("(prefers-color-scheme: dark)"): the device theme
// is flipped by hand and announced with a "change" event, as the browser does.
function fakeQuery(dark: boolean): DarkQuery & { flip(next: boolean): void } {
  const target = new EventTarget();
  let matches = dark;
  return {
    get matches() {
      return matches;
    },
    addEventListener(type, listener) {
      target.addEventListener(type, listener);
    },
    flip(next) {
      matches = next;
      target.dispatchEvent(new Event("change"));
    },
  };
}

// The settings radio of this choice, as bind calls the action.
function pick(control: ThemeControl, root: HTMLElement, theme: string): void {
  control.actions.setTheme({
    args: { theme },
    key: undefined,
    event: new Event("change"),
    element: root,
  });
}

function dark(root: HTMLElement): boolean {
  return root.classList.contains("dark");
}

test("theme: a dark device sets body.dark at once", (root) => {
  themeControl(root, fakeQuery(true));
  assertEquals(dark(root), true);
});

test("theme: a light device leaves body without dark", (root) => {
  root.classList.add("dark");
  themeControl(root, fakeQuery(false));
  assertEquals(dark(root), false);
});

test("theme: the class follows the device when it changes", (root) => {
  const query = fakeQuery(false);
  themeControl(root, query);
  query.flip(true);
  assertEquals(dark(root), true, "after the switch to dark");
  query.flip(false);
  assertEquals(dark(root), false, "after the switch back to light");
});

test("theme: «светлая» on a dark device, and the device no longer matters", (root) => {
  const query = fakeQuery(true);
  const control = themeControl(root, query);
  pick(control, root, "light");
  assertEquals(dark(root), false, "light chosen");
  query.flip(false);
  query.flip(true);
  assertEquals(dark(root), false, "the device turned dark again");
});

test("theme: «тёмная» on a light device, and the device no longer matters", (root) => {
  const query = fakeQuery(false);
  const control = themeControl(root, query);
  pick(control, root, "dark");
  assertEquals(dark(root), true, "dark chosen");
  query.flip(true);
  query.flip(false);
  assertEquals(dark(root), true, "the device turned light again");
});

test("theme: «как на устройстве» again follows the device at once and after", (root) => {
  const query = fakeQuery(true);
  const control = themeControl(root, query);
  pick(control, root, "light");
  pick(control, root, "device");
  assertEquals(dark(root), true, "back to the dark device");
  query.flip(false);
  assertEquals(dark(root), false, "the device turned light");
});

test("theme: an unknown choice is a program error and changes nothing", (root) => {
  const control = themeControl(root, fakeQuery(false));
  pick(control, root, "dark");
  throwsWith(() => pick(control, root, "sepia"), "setTheme: unknown theme");
  throwsWith(() => pick(control, root, "Dark"), "setTheme: unknown theme");
  assertEquals(dark(root), true, "still dark");
});

test("parseThemeChoice: the three choices and nothing else", () => {
  assertEquals(["device", "light", "dark", "", "Dark", "auto", "system"].map(parseThemeChoice), [
    "device",
    "light",
    "dark",
    null,
    null,
    null,
    null,
  ]);
});

// The choice is kept across starts: a memory the test
// reads and writes by hand.
function memory(saved: string | null): ThemeMemory & { readonly saved: () => string | null } {
  let value = saved;
  return {
    load: () => value,
    save: (choice) => {
      value = choice;
    },
    saved: () => value,
  };
}

test("theme: a kept «тёмная» starts dark on a light device", (root) => {
  const control = themeControl(root, fakeQuery(false), memory("dark"));
  assertEquals(dark(root), true);
  assertEquals(control.choice(), "dark");
});

test("theme: a kept «светлая» starts light on a dark device", (root) => {
  themeControl(root, fakeQuery(true), memory("light"));
  assertEquals(dark(root), false);
});

test("theme: nothing kept or a kept value it does not know — as on the device", (root) => {
  const nothing = themeControl(root, fakeQuery(true), memory(null));
  assertEquals([nothing.choice(), dark(root)], ["device", true], "nothing kept");
  const unknown = themeControl(root, fakeQuery(true), memory("sepia"));
  assertEquals([unknown.choice(), dark(root)], ["device", true], "a value it does not know");
});

test("theme: a picked choice is kept", (root) => {
  const kept = memory(null);
  const control = themeControl(root, fakeQuery(false), kept);
  pick(control, root, "dark");
  assertEquals(kept.saved(), "dark");
  pick(control, root, "device");
  assertEquals(kept.saved(), "device");
});

test("localThemeMemory: keeps the choice in the given Storage", () => {
  const key = `z4ka-test-theme-${Date.now()}`;
  try {
    const kept = localThemeMemory(localStorage, key);
    assertEquals(kept.load(), null, "nothing yet");
    kept.save("light");
    assertEquals(localThemeMemory(localStorage, key).load(), "light", "read by another");
  } finally {
    localStorage.removeItem(key);
  }
});

test("localThemeMemory: a Storage that throws (blocked) keeps nothing and breaks nothing", () => {
  const blocked = {
    getItem(): string | null {
      throw new DOMException("blocked", "SecurityError");
    },
    setItem(): void {
      throw new DOMException("blocked", "SecurityError");
    },
  };
  const kept = localThemeMemory(blocked, "k");
  assertEquals(kept.load(), null);
  kept.save("dark");
});

// The page is painted before its code runs, so before the theme's class is on
// <body>: a dark phone must not flash white (user, 2026-12-26).
test("theme: until its class is set the page takes the device's own light or dark", async (root) => {
  const frame = document.createElement("iframe");
  frame.srcdoc = "";
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame.contentDocument;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  const scheme = () => view.getComputedStyle(doc.documentElement).colorScheme;
  const canvas = doc.createElement("p");
  canvas.style.backgroundColor = "Canvas";
  const surface = () => view.getComputedStyle(doc.body).backgroundColor;
  doc.body.append(canvas);
  assertEquals(scheme(), "light dark", "no class yet: as on the device");
  assertEquals(surface(), view.getComputedStyle(canvas).backgroundColor, "the system's blank page");
  themeControl(doc.body, { matches: false, addEventListener: () => undefined });
  assertEquals(scheme(), "light");
  const light = surface();
  themeControl(doc.body, { matches: true, addEventListener: () => undefined });
  assertEquals(scheme(), "dark");
  assertEquals(surface() === light, false, "the palette's own surface");
});
