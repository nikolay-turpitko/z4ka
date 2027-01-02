// The titles of the screens: on every screen the
// same small line at the same place; a step of the schedule form stands in it.
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { pageDocument } from "../testing/page.ts";

function screens(): Element[] {
  return [...pageDocument().querySelectorAll(".screen")];
}

test("titles: every screen starts with its top app bar, its only <h1> in it", () => {
  for (const screen of screens()) {
    const bar = screen.firstElementChild;
    const where = `#${screen.id}`;
    assertEquals(bar?.localName, "header", `${where}: the bar first in the screen`);
    assertEquals(bar?.classList.contains("screen-bar"), true, where);
    assertEquals(bar?.classList.contains("fixed"), true, `${where}: sticks to the top`);
    const title = bar?.querySelector("h1");
    assertEquals(title?.classList.contains("screen-title"), true, where);
    assertEquals(title?.id, screen.getAttribute("aria-labelledby"), `${where}: names the screen`);
    assertEquals(screen.querySelectorAll("h1").length, 1, where);
  }
});

test("titles: every title stands in the bar's row, between its buttons", () => {
  for (const screen of screens()) {
    const place = screen.querySelector("h1")?.parentElement;
    assertEquals(place?.localName, "nav", `#${screen.id}`);
    assertEquals(place?.parentElement?.classList.contains("screen-bar"), true, `#${screen.id}`);
  }
});

test("titles: a form in steps names itself first, then the step, in its title", () => {
  const steps = screens()
    .filter((s) => s.querySelector("h1 .step") !== null)
    .map((s) => [
      s.id,
      ...[...s.querySelectorAll("h1 [data-t]")].map((el) => el.getAttribute("data-t")),
    ]);
  assertEquals(steps, [
    ["payment", "payment.title"],
    ["series", "series.title", "step.series1"],
    ["series-when", "series.title", "step.series2"],
    ["series-period", "series.title", "step.series3"],
  ]);
  assertEquals(pageDocument().querySelectorAll('[data-t^="step."]:not(h1 *)').length, 0);
});

// The icon before the title is the one of the button that opens the screen.
test("titles: every screen and every question has its icon", () => {
  const page = pageDocument();
  const icon = (el: Element | null | undefined) => el?.querySelector("use")?.getAttribute("href");
  const screens = [...page.querySelectorAll(".screen")].map((s) => {
    const before = s.querySelector("h1")?.previousElementSibling;
    return [s.id, before?.matches("i.title-icon") ? icon(before) : "none"];
  });
  assertEquals(Object.fromEntries(screens), {
    panel: "#i-users",
    schedule: "#i-calendar",
    client: "#i-user",
    payment: "#i-coin",
    series: "#i-calendar-plus",
    "series-when": "#i-calendar-plus",
    "series-period": "#i-calendar-plus",
    start: "#i-dumbbell",
    settings: "#i-gear",
    "client-new": "#i-user-plus",
    "lesson-new": "#i-calendar-plus",
  });
  const questions = [...page.querySelectorAll("dialog")].map((d) => [
    d.id,
    icon(d.querySelector("form > i.title-icon:first-child")),
  ]);
  assertEquals(Object.fromEntries(questions), {
    confirm: "#i-alert",
    "void-payment": "#i-coin",
    "archive-client": "#i-archive",
  });
});

// Templates hold their rows apart from the page: look into them too.
function everywhere(root: ParentNode, selector: string): Element[] {
  return [
    ...root.querySelectorAll(selector),
    ...[...root.querySelectorAll("template")].flatMap((t) => everywhere(t.content, selector)),
  ];
}

test("folds: everything that folds ends in the arrow that turns when open", () => {
  const folds = everywhere(pageDocument(), "details:not(.filter) > summary");
  assertEquals(folds.length, 6, "receipts, archive, blocks, payments, past blocks and their rows");
  for (const summary of folds) {
    const last = summary.lastElementChild;
    const where = summary.textContent ?? "";
    assertEquals(last?.matches("i.fold"), true, where);
    assertEquals(last?.querySelector("use")?.getAttribute("href"), "#i-chevron", where);
  }
});

test("buttons: a button with words has an icon, but the chips and the answers of a question", () => {
  const bare = everywhere(pageDocument(), "button:not(.chip, dialog button)")
    .filter((b) => b.querySelector("i") === null)
    .map((b) => b.getAttribute("data-action"));
  assertEquals(bare, []);
});
