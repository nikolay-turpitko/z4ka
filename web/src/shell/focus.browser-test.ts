// The bottom bar sticks to the window, so a control that gets the focus from
// the keyboard must scroll clear of it, not stop behind it; a form, a
// full-screen dialog, has no bar, and the window's end counts. Checked on the
// real page with its real styles, in a frame the size of a small phone (a
// scripted focus() scrolls like the Tab key does).
import appCss from "../../static/app.css" with { type: "text" };
import beerCss from "../../static/vendor/beercss/beer.min.css" with { type: "text" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h } from "../testing/dom.ts";
import { pageDocument } from "../testing/page.ts";

type Phone = { readonly doc: Document; readonly bar: Element };

// The page in a frame; nothing is bound, so the parts that wait for the first
// render are uncovered by hand.
async function phone(
  root: HTMLElement,
  width: number,
  height: number,
  compact: boolean,
): Promise<Phone> {
  // srcdoc: an empty frame would be laid out in quirks mode, the page is not.
  const frame = h("iframe", { srcdoc: "", width: String(width), height: String(height) });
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
  if (compact) {
    doc.documentElement.classList.add("density-compact");
  }
  for (const el of doc.querySelectorAll("[data-cloak]")) {
    el.removeAttribute("data-cloak");
  }
  const bar = doc.querySelector(".main-bar");
  if (bar === null) {
    throw new Error("no bar");
  }
  return { doc, bar };
}

// The controls of a screen in the order of the Tab key.
const CONTROLS = "a[href], button, input, select, textarea, summary";

// What a failure calls a control: the page is not bound, so there are no words.
function name(el: Element): string {
  const key = el.getAttribute("data-t") ?? el.querySelector("[data-t]")?.getAttribute("data-t");
  return el.id || (el.getAttribute("name") ?? key ?? el.localName);
}

for (const compact of [false, true]) {
  for (const [width, height] of [
    [320, 480],
    [320, 640],
  ] as const) {
    const density = compact ? ", compact" : "";
    test(`focus: no control stops behind the bar, ${width} x ${height}${density}`, async (root) => {
      const { doc, bar } = await phone(root, width, height, compact);
      const covered: string[] = [];
      let walked = 0;
      let scrolled = 0;
      const barShown: string[] = [];
      for (const screen of doc.querySelectorAll(".screen")) {
        screen.classList.add("current");
        doc.defaultView?.scrollTo(0, 0);
        const isBar = doc.defaultView?.getComputedStyle(bar).display !== "none";
        if (isBar) {
          barShown.push(screen.id);
        }
        const end = isBar ? bar.getBoundingClientRect().top : height;
        for (const el of screen.querySelectorAll<HTMLElement>(CONTROLS)) {
          el.focus();
          // A hidden control (a closed menu's) does not take the focus.
          if (doc.activeElement !== el) {
            continue;
          }
          walked += 1;
          if (el.getBoundingClientRect().bottom > end) {
            covered.push(`#${screen.id} ${name(el)}`);
          }
        }
        scrolled += doc.defaultView?.scrollY ?? 0;
        screen.classList.remove("current");
      }
      assertEquals(covered, []);
      assertEquals(
        barShown,
        [...doc.querySelectorAll(".screen:not(.full-dialog)")].map((s) => s.id),
        "the bar is under every screen but a form",
      );
      assertEquals(walked > 50, true, `the walk took ${walked} controls`);
      assertEquals(scrolled > 0, true, "some screen is longer than the window");
    });
  }
}
