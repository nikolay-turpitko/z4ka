// The bottom bar: one for the whole page, three buttons,
// the sections only. The router marks the item of the current screen; a form
// is a full-screen dialog and covers the bar; creation is a section's FAB.
// Driven on the real markup and the real history of the test page.
import { connect } from "../bind/bind.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { until } from "../testing/dom.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import { catalogOf } from "./i18n.ts";
import { type Router, screenRouter } from "./router.ts";

const ITEMS = ["nav.panel", "nav.schedule", "nav.settings"] as const;

type State = {
  // The marked item and its aria-current.
  readonly current: (typeof ITEMS)[number] | null;
  readonly as: "page" | "true" | null;
};

// What the bar shows on every screen of the page.
const STATES: Readonly<Record<string, State>> = {
  panel: { current: "nav.panel", as: "page" },
  schedule: { current: "nav.schedule", as: "page" },
  client: { current: "nav.panel", as: "true" },
  settings: { current: "nav.settings", as: "page" },
  start: { current: null, as: null },
  "client-new": { current: "nav.panel", as: "true" },
  "lesson-new": { current: "nav.schedule", as: "true" },
  payment: { current: null, as: null },
  series: { current: null, as: null },
  "series-when": { current: null, as: null },
  "series-period": { current: null, as: null },
};

function buttons(root: ParentNode): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>(".main-bar button")];
}

// The catalog key of an item's word.
function word(item: Element): string {
  return item.querySelector("[data-t]")?.getAttribute("data-t") ?? "no word";
}

function item(root: ParentNode, key: string): HTMLButtonElement {
  const found = buttons(root).find((b) => word(b) === key);
  if (found === undefined) {
    throw new Error(`no item ${key}`);
  }
  return found;
}

// The bar, and a bare section per screen with the attributes of the real one;
// root stands for <body>.
function mount(root: HTMLElement, hash: string): Router {
  // No new entry: the browser keeps 50 of them for the whole test page.
  history.replaceState(null, "", hash);
  for (const id of Object.keys(STATES)) {
    const section = pageElement(id);
    section.replaceChildren();
    root.append(section);
  }
  root.append(pageElement("main-bar"));
  return screenRouter(window, root);
}

function bind(root: HTMLElement, router: Router): void {
  connect(root, { catalog: catalogOf(ru), actions: router.actions }).render({});
}

function shown(root: HTMLElement): string[] {
  return [...root.querySelectorAll(".screen.current")].map((s) => s.id);
}

test("bar: one for the page, outside the screens (a top app bar has a nav of its own)", () => {
  const page = pageDocument();
  assertEquals(
    [...page.querySelectorAll("nav:not(.screen-bar > nav)")].map((n) => [
      n.id,
      n.parentElement?.localName,
    ]),
    [["main-bar", "body"]],
  );
});

test("bar: three buttons in order, each with an icon of its own", () => {
  const bar = pageDocument();
  assertEquals(buttons(bar).map(word), [...ITEMS]);
  assertEquals(
    buttons(bar).map((b) => b.type),
    ITEMS.map(() => "button"),
  );
  assertEquals(bar.querySelectorAll(".main-bar a").length, 0, "a link cannot be disabled");
  const icons = buttons(bar).map((b) => b.querySelector("use")?.getAttribute("href"));
  assertEquals(new Set(icons).size, ITEMS.length);
});

test("bar: the table of this test names every screen of the page", () => {
  const ids = [...pageDocument().querySelectorAll(".screen")].map((s) => s.id);
  assertEquals(ids.sort(), Object.keys(STATES).sort());
});

test("bar: on every screen the right item is marked, and the bar is on", (root) => {
  const router = mount(root, "#panel");
  for (const [id, state] of Object.entries(STATES)) {
    router.replace(id);
    assertEquals(
      buttons(root).map((b) => b.disabled),
      ITEMS.map(() => false),
      `#${id}: on`,
    );
    assertEquals(
      buttons(root).map((b) => b.getAttribute("aria-current")),
      ITEMS.map((key) => (key === state.current ? state.as : null)),
      `#${id}: marked`,
    );
  }
  router.disconnect();
});

test("bar: the first screen sets it too", (root) => {
  const router = mount(root, "#schedule");
  assertEquals(item(root, "nav.schedule").getAttribute("aria-current"), "page");
  router.disconnect();
});

// The forms of the page: full-screen dialogs, the bar hidden under them.
const DIALOGS = ["client-new", "lesson-new", "payment", "series", "series-when", "series-period"];

test("bar: every form is a full-screen dialog, and only a form", () => {
  const page = pageDocument();
  assertEquals(
    [...page.querySelectorAll(".screen.full-dialog")].map((s) => s.id).sort(),
    [...DIALOGS].sort(),
  );
  assertEquals(
    [...page.querySelectorAll(".screen:has(form)")].map((s) => s.id).sort(),
    [...DIALOGS].sort(),
  );
});

test("bar: a section creates by its FAB: a new client on the panel, a new lesson in the schedule", () => {
  const page = pageDocument();
  const fabs = [...page.querySelectorAll(".screen > .fab")].map((f) => [
    f.closest(".screen")?.id,
    f.querySelector("[data-t]")?.getAttribute("data-t"),
    f.getAttribute("href") ?? f.getAttribute("data-action"),
    f.querySelector("use")?.getAttribute("href"),
  ]);
  assertEquals(fabs, [
    ["panel", "panel.newClient", "#client-new", "#i-user-plus"],
    ["schedule", "schedule.newLesson", "newLesson", "#i-calendar-plus"],
  ]);
});

// A tap and the screen it shows: a jump may step back first, asynchronously.
async function tap(root: HTMLElement, key: string, id: string): Promise<void> {
  item(root, key).click();
  await until(() => shown(root).join() === id, `#${id} after ${key}`);
}

test("bar: a tap opens the item's screen", async (root) => {
  const router = mount(root, "#client");
  bind(root, router);
  await tap(root, "nav.schedule", "schedule");
  await tap(root, "nav.settings", "settings");
  await tap(root, "nav.panel", "panel");
  const length = history.length;
  item(root, "nav.panel").click();
  assertEquals(history.length, length, "the screen already shown adds no entry");
  router.disconnect();
});
