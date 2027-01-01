// The colour: three choices in the settings and a class on
// <html> that picks a palette of static/palette.css; the choice is kept across
// starts in localStorage (src/shell/color.ts). root plays the part of <html>.
// The last test measures the real palette on the page with its real styles.
import appCss from "../../static/app.css" with { type: "text" };
import paletteCss from "../../static/palette.css" with { type: "text" };
import beerCss from "../../static/vendor/beercss/beer.min.css" with { type: "text" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h } from "../testing/dom.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import {
  type ColorControl,
  type ColorMemory,
  colorControl,
  localColorMemory,
  markColorChoice,
  parseColorChoice,
} from "./color.ts";

// The settings radio of this choice, as bind calls the action.
function pick(control: ColorControl, root: HTMLElement, color: string): void {
  control.actions.setColor({
    args: { color },
    key: undefined,
    event: new Event("change"),
    element: root,
  });
}

function classes(root: HTMLElement): [boolean, boolean] {
  return [root.classList.contains("color-green"), root.classList.contains("color-orange")];
}

// A colour choice is found by its word, not by the attribute under test: a
// swapped data-arg-color must fail the test.
function choice(root: HTMLElement, key: string): HTMLInputElement {
  const input = root
    .querySelector(`label [data-t="${key}"]`)
    ?.closest("label")
    ?.querySelector("input");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`no color choice ${key}`);
  }
  return input;
}

function checked(root: HTMLElement): boolean[] {
  return ["settings.color.purple", "settings.color.green", "settings.color.orange"].map(
    (key) => choice(root, key).checked,
  );
}

// The choice is kept across starts: a memory the test reads and writes by hand.
function memory(saved: string | null): ColorMemory & { readonly saved: () => string | null } {
  let value = saved;
  return {
    load: () => value,
    save: (color) => {
      value = color;
    },
    saved: () => value,
  };
}

test("color: «Зелёный» sets the class at once and is kept, «Фиолетовый» drops it", (root) => {
  const kept = memory(null);
  const control = colorControl(root, kept);
  pick(control, root, "green");
  assertEquals(classes(root), [true, false], "green only");
  assertEquals(kept.saved(), "green");
  pick(control, root, "purple");
  assertEquals(classes(root), [false, false], "the green class dropped");
  assertEquals(kept.saved(), "purple");
});

test("color: a kept «Оранжевый» starts orange and is the checked one", (root) => {
  root.append(pageElement("settings"));
  const control = colorControl(root, memory("orange"));
  markColorChoice(root, control.choice());
  assertEquals(classes(root), [false, true], "orange");
  assertEquals(checked(root), [false, false, true], "«Оранжевый» checked");
});

test("color: a kept value it does not know — «Фиолетовый»", (root) => {
  const control = colorControl(root, memory("pink"));
  assertEquals(control.choice(), "purple");
  assertEquals(classes(root), [false, false], "no colour class");
});

test("parseColorChoice: the three choices and nothing else", () => {
  assertEquals(["purple", "green", "orange", "", "Green", "blue"].map(parseColorChoice), [
    "purple",
    "green",
    "orange",
    null,
    null,
    null,
  ]);
});

test("localColorMemory: keeps the choice under the page's key", () => {
  const kept = localColorMemory(localStorage);
  assertEquals(kept.load(), localStorage.getItem("z4ka.color"), "the same key");
  try {
    kept.save("green");
    assertEquals(localColorMemory(localStorage).load(), "green", "read by another");
  } finally {
    localStorage.removeItem("z4ka.color");
  }
  assertEquals(kept.load(), null, "nothing left");
});

// The page in a frame with its real styles; nothing is bound, so the class is
// put on <html> and on <body> by hand.
async function page(root: HTMLElement): Promise<Document> {
  // srcdoc: an empty frame would be laid out in quirks mode, the page is not.
  const frame = h("iframe", { srcdoc: "" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, paletteCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  doc.body.replaceWith(doc.importNode(pageDocument().body, true));
  return doc;
}

function primary(doc: Document): string {
  const view = doc.defaultView;
  if (view === null) {
    throw new Error("no frame window");
  }
  return view.getComputedStyle(doc.body).getPropertyValue("--primary").trim();
}

test("color: the page's palette is purple by default, green and orange by class", async (root) => {
  const doc = await page(root);
  assertEquals(primary(doc), "#65558f", "purple by default");
  doc.documentElement.classList.add("color-green");
  assertEquals(primary(doc), "#006c2d", "green");
  doc.documentElement.classList.remove("color-green");
  doc.documentElement.classList.add("color-orange");
  assertEquals(primary(doc), "#9b4000", "orange");
  doc.body.classList.add("dark");
  assertEquals(primary(doc), "#ffb692", "orange in the dark theme");
});

test("color: «Фиолетовый» puts no colour class at all", (root) => {
  const control = colorControl(root, memory(null));
  const colorClasses = () => [...root.classList].filter((c) => c.startsWith("color-"));
  assertEquals(colorClasses(), [], "at the start");
  pick(control, root, "green");
  pick(control, root, "purple");
  assertEquals(colorClasses(), [], "picked again");
});
