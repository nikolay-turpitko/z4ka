// The density: density-compact on <html> shrinks the rows of
// the lists, the fields, the actions of the client card and the bottom bar by
// 0,5rem, at the same text; the tap targets of the rows stay 2,5rem, the FAB
// steps up with the bar. Measured on the real page with its real styles, in a
// frame the size of a small phone (as focus.browser-test.ts does).
import appCss from "../../static/app.css" with { type: "text" };
import beerCss from "../../static/vendor/beercss/beer.min.css" with { type: "text" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h } from "../testing/dom.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import { DENSITY_KEY, markDensityChoice } from "./density.ts";

// The page in a frame at 360 px, the screens of interest shown; nothing is
// bound, so the panel's row is put into its list from the template.
async function phone(root: HTMLElement): Promise<Document> {
  // srcdoc: an empty frame would be laid out in quirks mode, the page is not.
  const frame = h("iframe", { srcdoc: "", width: "360", height: "640" });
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
  for (const el of doc.querySelectorAll("[data-cloak]")) {
    el.removeAttribute("data-cloak");
  }
  for (const id of ["panel", "client"]) {
    doc.getElementById(id)?.classList.add("current");
  }
  const list = doc.querySelector('#panel ul.list[data-list="panel.rows"]');
  const template = list?.querySelector<HTMLTemplateElement>("template");
  const row = template?.content.firstElementChild;
  if (list === null || !row) {
    throw new Error("no panel row in the page");
  }
  list.append(doc.importNode(row, true));
  return doc;
}

function one(doc: Document, selector: string): Element {
  const el = doc.querySelector(selector);
  if (el === null) {
    throw new Error(`no ${selector}`);
  }
  return el;
}

function height(el: Element): number {
  return el.getBoundingClientRect().height;
}

function px(value: string): number {
  const size = Number.parseFloat(value);
  if (!Number.isFinite(size)) {
    throw new Error(`not a length: ${value}`);
  }
  return size;
}

// The shrink of the compact density at the page's root size, with 1 px of
// layout rounding allowed.
function shrunk(doc: Document, before: number, after: number, what: string): void {
  const root = px(doc.defaultView?.getComputedStyle(doc.documentElement).fontSize ?? "");
  const by = before - after;
  assertEquals(Math.abs(by - 0.5 * root) <= 1, true, `${what}: ${by} px, want ${0.5 * root}`);
}

test("density: compact shrinks the lists, the fields, the card actions and the bar", async (root) => {
  const doc = await phone(root);
  const row = one(doc, '#panel ul.list[data-list="panel.rows"] > li');
  const source = one(doc, "#panel .field");
  const holder = doc.createElement("div");
  const field = doc.importNode(source, true);
  holder.append(field, doc.importNode(source, true));
  one(doc, "#panel").append(holder);
  const action = one(doc, "#client .list.card-actions > li > button");
  const bar = one(doc, ".main-bar");
  const fab = one(doc, "#panel > .fab");
  const icon = one(doc, '#panel ul.list[data-list="panel.rows"] > li > .row-action');
  const second = holder.lastElementChild;
  if (second === null) {
    throw new Error("one field in the form");
  }

  const normal = {
    row: height(row),
    field: height(field),
    gap: second.getBoundingClientRect().top - field.getBoundingClientRect().bottom,
    action: height(action),
    bar: height(bar),
    fab: px(doc.defaultView?.getComputedStyle(fab).insetBlockEnd ?? ""),
    icon: height(icon),
    text: px(doc.defaultView?.getComputedStyle(doc.body).fontSize ?? ""),
  };

  doc.documentElement.classList.add("density-compact");

  shrunk(doc, normal.row, height(row), "a list row");
  shrunk(doc, normal.field, height(field), "a field");
  shrunk(
    doc,
    normal.gap,
    second.getBoundingClientRect().top - field.getBoundingClientRect().bottom,
    "the gap between fields",
  );
  shrunk(doc, normal.action, height(action), "a card action");
  shrunk(doc, normal.bar, height(bar), "the bottom bar");
  shrunk(
    doc,
    normal.fab,
    px(doc.defaultView?.getComputedStyle(fab).insetBlockEnd ?? ""),
    "the FAB above the bar",
  );
  assertEquals(height(icon), normal.icon, "the row's icon button stays its size");
  assertEquals(normal.icon >= 2.5 * normal.text - 1, true, "the tap target is 2,5rem");
  assertEquals(
    px(doc.defaultView?.getComputedStyle(doc.body).fontSize ?? ""),
    normal.text,
    "the text stays",
  );
});

// A row of a list in the client card, put from its template into a shown section.
function cardRow(doc: Document, list: string): Element {
  const ul = one(doc, `#client ul.list[data-list="${list}"]`);
  ul.closest("[data-show]")?.removeAttribute("data-show");
  const row = ul.querySelector<HTMLTemplateElement>("template")?.content.firstElementChild;
  if (!row) {
    throw new Error(`no row in ${list}`);
  }
  const copy = doc.importNode(row, true);
  ul.append(copy);
  return copy;
}

test("density: the rows of the card actions, of an open block and of the history shrink as rows", async (root) => {
  const doc = await phone(root);
  const action = one(doc, "#client .list.card-actions > li:not([data-show])");
  const block = cardRow(doc, "client.blocks");
  // The block's table is folded on the card until a touch; density is about
  // its open row.
  block.querySelector("details")?.setAttribute("open", "");
  const held = cardRow(doc, "client.history");
  const normal = { action: height(action), block: height(block), held: height(held) };
  doc.documentElement.classList.add("density-compact");
  shrunk(doc, normal.action, height(action), "a card action's row");
  shrunk(doc, normal.block, height(block), "an open block's row");
  shrunk(doc, normal.held, height(held), "a history row");
});

test("density: the top bar and the FAB keep their size, the scroll stops 0,5rem lower", async (root) => {
  const doc = await phone(root);
  const view = doc.defaultView;
  if (!view) {
    throw new Error("no frame window");
  }
  const top = one(doc, "#client .screen-bar");
  const back = one(doc, "#client .screen-bar a.circle");
  const fab = one(doc, "#panel > .fab");
  const scrollEnd = () => px(view.getComputedStyle(doc.documentElement).scrollPaddingBlockEnd);
  const normal = {
    top: height(top),
    back: [back.getBoundingClientRect().width, height(back)],
    fab: [fab.getBoundingClientRect().width, height(fab)],
    scroll: scrollEnd(),
  };
  doc.documentElement.classList.add("density-compact");
  assertEquals(height(top), normal.top, "the top bar");
  assertEquals(
    [back.getBoundingClientRect().width, height(back)],
    normal.back,
    "the top bar's icon button",
  );
  assertEquals([fab.getBoundingClientRect().width, height(fab)], normal.fab, "the FAB");
  shrunk(doc, normal.scroll, scrollEnd(), "the scroll padding at the bar");
});

test("density: the kept choice is checked in the settings and kept under its own key", (root) => {
  root.append(pageElement("settings"));
  const radios = () =>
    [...root.querySelectorAll<HTMLInputElement>('input[name="density"]')].map((r) => r.checked);
  markDensityChoice(root, "compact");
  assertEquals(radios(), [false, true], "«Компактная» checked");
  markDensityChoice(root, "normal");
  assertEquals(radios(), [true, false], "«Обычная» checked");
  assertEquals(DENSITY_KEY, "z4ka.density");
});

// The one element under el the selector finds.
function oneIn(el: ParentNode, selector: string): Element {
  const found = el.querySelector(selector);
  if (found === null) {
    throw new Error(`no ${selector}`);
  }
  return found;
}

// A row of the list from its template, put into the list.
function rowOf(doc: Document, list: Element): Element {
  const row =
    list.querySelector<HTMLTemplateElement>(":scope > template")?.content.firstElementChild;
  if (!row) {
    throw new Error("no row template in the list");
  }
  const el = doc.importNode(row, true);
  list.append(el);
  return el;
}

test("density: the «Состоялось» switch of a lesson row is a 2,5rem tap target in both densities", async (root) => {
  const doc = await phone(root);
  doc.getElementById("schedule")?.classList.add("current");
  const day = rowOf(doc, one(doc, '#schedule [data-list="schedule.days"]'));
  const rows = [
    rowOf(doc, oneIn(day, 'ul.list[data-list="lessons"]')),
    rowOf(doc, one(doc, '#client ul.list[data-list="client.lessons"]')),
    rowOf(doc, one(doc, '#client ul.list[data-list="client.history"]')),
  ];
  const text = px(doc.defaultView?.getComputedStyle(doc.body).fontSize ?? "");
  for (const compact of [false, true]) {
    doc.documentElement.classList.toggle("density-compact", compact);
    for (const [i, li] of rows.entries()) {
      const tap = height(oneIn(li, "label.switch"));
      assertEquals(
        tap >= 2.5 * text - 1,
        true,
        `row ${i}, compact=${compact}: ${tap} px, want 2,5rem`,
      );
    }
  }
});

test("panel rows: one height with a next lesson and without, each action at its own place", async (root) => {
  const doc = await phone(root);
  const list = one(doc, '#panel ul.list[data-list="panel.rows"]');
  const both = one(doc, '#panel ul.list[data-list="panel.rows"] > li');
  for (const chip of [...both.querySelectorAll(".chip")].slice(1)) {
    chip.remove();
  }
  // As bind draws them: what a row does not have is hidden.
  const row = (off: readonly string[]): Element => {
    const li = doc.importNode(both, true);
    for (const path of off) {
      for (const el of li.querySelectorAll(`[data-show="${path}"], [data-hide="${path}"]`)) {
        el.toggleAttribute("hidden", el.getAttribute("data-show") === path);
      }
    }
    list.append(li);
    return li;
  };
  for (const el of both.querySelectorAll('[data-hide="hasNext"]')) {
    el.setAttribute("hidden", "");
  }
  for (const el of both.querySelectorAll('[data-show="hasNext"], [data-t="panel.row.noNext"]')) {
    el.append("пн 12:00");
  }
  const left = (li: Element, icon: string): number =>
    Math.round(
      oneIn(li, `use[href="${icon}"]`).closest("button")?.getBoundingClientRect().left ?? 0,
    );
  const payOnly = row(["canHold"]);
  const holdOnly = row(["canPay"]);
  const noNext = row(["hasNext"]);
  assertEquals(left(payOnly, "#i-coin"), left(both, "#i-coin"), "«Оплата» stays");
  assertEquals(
    left(holdOnly, "#i-calendar-check"),
    left(both, "#i-calendar-check"),
    "«Состоялось» does not take the place of «Оплата»",
  );
  assertEquals(height(noNext), height(both), "one height");
});

test("tap targets: a panel row's link and a settings choice are 44 px at every size and density", async (root) => {
  const doc = await phone(root);
  doc.getElementById("settings")?.classList.add("current");
  const link = one(doc, '#panel ul.list[data-list="panel.rows"] > li > a.max');
  // A client with neither a badge nor a next lesson: the name alone.
  for (const el of link.querySelectorAll("[data-show]")) {
    el.remove();
  }
  oneIn(link, "b").textContent = "Тихий кит";
  const choices = [...doc.querySelectorAll("#settings fieldset > .radio")];
  assertEquals(choices.length > 0, true, "the settings have choices");
  for (const size of ["", "size-medium", "size-small"]) {
    for (const density of ["", "density-compact"]) {
      doc.documentElement.className = `${size} ${density}`.trim();
      for (const el of [link, ...choices]) {
        const tap = height(el);
        assertEquals(tap >= 44, true, `${size} ${density} ${el.className}: ${tap} px, want 44`);
      }
    }
  }
});

test("top bar: its fill reaches both edges of the window, its title stays in line with the page", async (root) => {
  const doc = await phone(root);
  const bar = one(doc, "#panel > .screen-bar").getBoundingClientRect();
  assertEquals([bar.left, bar.right], [0, doc.documentElement.clientWidth], "the bar's edges");
  const nav = one(doc, "#panel > .screen-bar > nav").getBoundingClientRect();
  const list = one(doc, "#panel > ul.list").getBoundingClientRect();
  assertEquals([nav.left, nav.right], [list.left, list.right], "the bar's content");
});

// Beer's .transparent wins with !important: the filled button must not have it,
// or a held lesson looks as one still to be marked (seen on 2026-12-26).
test("panel: «Состоялось» that is on is filled, the one to press is not", async (root) => {
  const doc = await phone(root);
  const fill = (name: string) =>
    doc.defaultView?.getComputedStyle(one(doc, `#panel ul.list > li > [data-action="${name}"]`))
      .backgroundColor;
  assertEquals(fill("markClientHeld"), "rgba(0, 0, 0, 0)");
  assertEquals(fill("unmarkClientHeld") === "rgba(0, 0, 0, 0)", false);
});

test("panel rows: the actions stand at the name's level, the badge and the next lesson in one line under it", async (root) => {
  const doc = await phone(root);
  const li = one(doc, '#panel ul.list[data-list="panel.rows"] > li');
  for (const chip of [...li.querySelectorAll(".chip")].slice(1)) {
    chip.remove();
  }
  for (const el of li.querySelectorAll('.awaiting, [data-hide="hasNext"], .row-action.held')) {
    el.remove();
  }
  oneIn(li, "b").textContent = "Очень длинное имя клиента, которое не помещается";
  oneIn(li, '[data-field="next"]').textContent = "пн 12:00";
  const middle = (el: Element): number => {
    const r = el.getBoundingClientRect();
    return (r.top + r.bottom) / 2;
  };
  for (const look of ["", "size-small density-compact"]) {
    doc.documentElement.className = look;
    const name = oneIn(li, "b");
    const chip = oneIn(li, ".chip");
    const next = oneIn(li, '[data-field="next"]');
    for (const button of li.querySelectorAll(".row-action")) {
      assertEquals(Math.abs(middle(button) - middle(name)) <= 1, true, `${look}: a button's level`);
    }
    const nameBox = name.getBoundingClientRect();
    assertEquals(chip.getBoundingClientRect().top >= nameBox.bottom - 1, true, `${look}: under`);
    assertEquals(Math.abs(middle(chip) - middle(next)) <= 2, true, `${look}: one line`);
    // The long name ends before the first button, and the button gets the touch.
    const first = oneIn(li, ".row-action").getBoundingClientRect();
    const view = doc.defaultView;
    const text = nameBox.right - px(view?.getComputedStyle(name).paddingInlineEnd ?? "");
    assertEquals(text <= first.left + 1, true, `${look}: the name stops at the buttons`);
    const hit = doc.elementFromPoint(first.left + first.width / 2, first.top + first.height / 2);
    assertEquals(hit?.closest("button")?.getAttribute("data-action"), "markClientHeld", look);
  }
});

test("folding rows: the whole row is the touch area, and its words do not move when it opens", async (root) => {
  const doc = await phone(root);
  for (const list of ["client.blocks", "client.payments"]) {
    const li = cardRow(doc, list);
    const summary = oneIn(li, "summary");
    for (const look of ["", "density-compact"]) {
      doc.documentElement.className = look;
      const fold = oneIn(li, "details");
      fold.removeAttribute("open");
      const row = li.getBoundingClientRect();
      const touch = summary.getBoundingClientRect();
      assertEquals([touch.width, touch.height], [row.width, row.height], `${list} ${look}`);
      const left = oneIn(summary, ".max").getBoundingClientRect().left;
      fold.setAttribute("open", "");
      assertEquals(oneIn(summary, ".max").getBoundingClientRect().left, left, `${list} ${look}`);
    }
  }
});
