// The text size: three choices in the settings, a class on
// <html> that moves Beer's --size, and the choice kept across starts in
// localStorage (src/shell/size.ts). root plays the part of <html>. The last
// test measures the real text of the real page with its real styles.
import appCss from "../../static/app.css" with { type: "text" };
import beerCss from "../../static/vendor/beercss/beer.min.css" with { type: "text" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, throwsWith } from "../testing/dom.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import {
  localSizeMemory,
  markSizeChoice,
  parseSizeChoice,
  type SizeControl,
  type SizeMemory,
  sizeControl,
} from "./size.ts";

// The settings radio of this choice, as bind calls the action.
function pick(control: SizeControl, root: HTMLElement, size: string): void {
  control.actions.setSize({
    args: { size },
    key: undefined,
    event: new Event("change"),
    element: root,
  });
}

function classes(root: HTMLElement): [boolean, boolean] {
  return [root.classList.contains("size-medium"), root.classList.contains("size-small")];
}

// A size choice is found by its word, not by the attribute under test: a
// swapped data-arg-size must fail the test.
function choice(root: HTMLElement, key: string): HTMLInputElement {
  const input = root
    .querySelector(`label [data-t="${key}"]`)
    ?.closest("label")
    ?.querySelector("input");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`no size choice ${key}`);
  }
  return input;
}

function checked(root: HTMLElement): boolean[] {
  return ["settings.size.large", "settings.size.medium", "settings.size.small"].map(
    (key) => choice(root, key).checked,
  );
}

// The choice is kept across starts: a memory the test reads and
// writes by hand.
function memory(saved: string | null): SizeMemory & { readonly saved: () => string | null } {
  let value = saved;
  return {
    load: () => value,
    save: (size) => {
      value = size;
    },
    saved: () => value,
  };
}

test("size: nothing kept — no class and «Крупный» checked", (root) => {
  root.append(pageElement("settings"));
  const control = sizeControl(root, memory(null));
  assertEquals(control.choice(), "large");
  assertEquals(classes(root), [false, false], "no size class");
  assertEquals(checked(root), [true, false, false], "«Крупный» checked");
});

test("size: «Средний» puts the class on at once, drops the other and is kept", (root) => {
  root.classList.add("size-small");
  const kept = memory(null);
  const control = sizeControl(root, kept);
  pick(control, root, "medium");
  assertEquals(classes(root), [true, false], "medium only");
  assertEquals(kept.saved(), "medium");
});

test("size: each choice drops the class of the one before", (root) => {
  const control = sizeControl(root, memory(null));
  pick(control, root, "medium");
  assertEquals(classes(root), [true, false], "medium");
  pick(control, root, "small");
  assertEquals(classes(root), [false, true], "small, medium dropped");
  pick(control, root, "large");
  assertEquals(classes(root), [false, false], "large, small dropped");
  pick(control, root, "medium");
  pick(control, root, "large");
  assertEquals(classes(root), [false, false], "large, medium dropped");
});

test("size: an unknown choice is a program error and changes nothing", (root) => {
  const kept = memory(null);
  const control = sizeControl(root, kept);
  pick(control, root, "small");
  throwsWith(() => pick(control, root, "huge"), "setSize: unknown size");
  throwsWith(() => pick(control, root, "Medium"), "setSize: unknown size");
  assertEquals(classes(root), [false, true], "still small");
  assertEquals(
    [control.choice(), kept.saved()],
    ["small", "small"],
    "the choice and the memory kept",
  );
});

test("size: a kept «Мелкий» starts small and is the checked one", (root) => {
  root.append(pageElement("settings"));
  const control = sizeControl(root, memory("small"));
  markSizeChoice(root, control.choice());
  assertEquals(classes(root), [false, true], "small");
  assertEquals(checked(root), [false, false, true], "«Мелкий» checked");
});

test("size: a kept value it does not know — «Крупный»", (root) => {
  const control = sizeControl(root, memory("huge"));
  assertEquals(control.choice(), "large");
  assertEquals(classes(root), [false, false], "no size class");
});

test("parseSizeChoice: the three choices and nothing else", () => {
  assertEquals(["large", "medium", "small", "", "Medium", "big", "normal"].map(parseSizeChoice), [
    "large",
    "medium",
    "small",
    null,
    null,
    null,
    null,
  ]);
});

test("localSizeMemory: keeps the choice under the page's key", () => {
  const kept = localSizeMemory(localStorage);
  assertEquals(kept.load(), localStorage.getItem("z4ka.size"), "the same key");
  try {
    kept.save("medium");
    assertEquals(localSizeMemory(localStorage).load(), "medium", "read by another");
  } finally {
    localStorage.removeItem("z4ka.size");
  }
  assertEquals(kept.load(), null, "nothing left");
});

test("localSizeMemory: a Storage that throws keeps nothing and breaks nothing", (root) => {
  const blocked = {
    getItem(): string | null {
      throw new DOMException("blocked", "SecurityError");
    },
    setItem(): void {
      throw new DOMException("blocked", "SecurityError");
    },
  };
  const kept = localSizeMemory(blocked, "k");
  assertEquals(kept.load(), null);
  kept.save("small");
  // The choice works until the end of the session, the error is swallowed.
  const control = sizeControl(root, kept);
  pick(control, root, "small");
  assertEquals(classes(root), [false, true], "small for the session");
});

// The page in a frame, with its real styles: nothing is bound, so the class is
// put on <html> by hand, as src/main.ts does before the first render.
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
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  doc.body.replaceWith(doc.importNode(pageDocument().body, true));
  return doc;
}

function textPx(doc: Document): number {
  const view = doc.defaultView;
  if (view === null) {
    throw new Error("no frame window");
  }
  return Math.round(Number.parseFloat(view.getComputedStyle(doc.body).fontSize));
}

test("size: the page's text is 18, 16 and 15 px", async (root) => {
  const doc = await page(root);
  assertEquals(textPx(doc), 18, "«Крупный» by default");
  doc.documentElement.classList.add("size-medium");
  assertEquals(textPx(doc), 16, "«Средний»");
  doc.documentElement.classList.remove("size-medium");
  doc.documentElement.classList.add("size-small");
  assertEquals(textPx(doc), 15, "«Мелкий»");
});
