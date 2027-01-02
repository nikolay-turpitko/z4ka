// «Назад» of the steps of a form, on the real screens of static/index.html:
// a step back over the app's history, or the parent from href in place of the
// screen when the app has no history yet. Driven on the real history of the
// test page, as router.browser-test.ts does.

import type { Action } from "../bind/bind.ts";
import { connect } from "../bind/bind.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import { screenBack } from "./back.ts";
import { catalogOf } from "./i18n.ts";
import { type Router, screenRouter } from "./router.ts";
import { sketchSubmits } from "./sketch.ts";

// The actions of the panel and the markup's stubs this test does not drive.
const noAction: Action = () => undefined;

// The page opened on hash. Before it, an entry outside the app, inside the
// test page: a wrong step back lands there and fails the test.
function start(hash: string): void {
  history.pushState(null, "", "#outside");
  history.pushState(null, "", hash);
}

// The screens with these ids in root; root stands for <body>.
function mount(root: HTMLElement, ...ids: string[]): Router {
  for (const id of ids) {
    root.append(pageElement(id));
  }
  // The question of «Убрать блок» on the card.
  root.append(pageElement("confirm"));
  const router = screenRouter(window, root);
  const back = screenBack(window, router);
  connect(root, {
    catalog: catalogOf(ru),
    actions: {
      ...back.actions,
      markClientHeld: noAction,
      unmarkClientHeld: noAction,
      markReceipt: noAction,
      markAllReceipts: noAction,
      openPayment: noAction,
      paymentTotal: noAction,
      setPaymentCount: noAction,
      setFilter: noAction,
      setQuery: noAction,
      openClient: noAction,
      setCardLessonHeld: noAction,
      cardPayment: noAction,
      cardNewLesson: noAction,
      showAllHistory: noAction,
      showAllPayments: noAction,
      askVoidPayment: noAction,
      removeBlock: noAction,
      archiveClient: noAction,
      confirmArchive: noAction,
      restoreClient: noAction,
      toggleNotes: noAction,
      togglePast: noAction,
    },
    submits: sketchSubmits,
  });
  return router;
}

function current(root: HTMLElement): string[] {
  return [...root.querySelectorAll(".screen.current")].map((s) => s.id);
}

function element(root: HTMLElement, selector: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(selector);
  if (el === null) {
    throw new Error(`no ${selector}`);
  }
  return el;
}

// «Назад» of a step, found by its catalog key, not by the attributes under
// test: a swapped href or a missing action must fail the test.
function backLink(root: ParentNode, screen: string): HTMLAnchorElement {
  const link = root.querySelector(`#${screen} [data-action="back"]`);
  if (!(link instanceof HTMLAnchorElement)) {
    throw new Error(`#${screen} has no link back`);
  }
  return link;
}

// The next popstate of the window; the router's handler, added earlier, has
// run by then.
function nextPopState(): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("no popstate in 1 s")), 1000);
    window.addEventListener(
      "popstate",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

// The top row of each form, a full-screen dialog of Material 3: the way out
// first — «✕» on a form and its first step, «Назад» on a later step — and its
// parent (the screen to show when there is no history); then the word of the
// way on, the last control of the row.
const FORMS: Readonly<Record<string, readonly [string, string, string]>> = {
  "client-new": ["nav.close", "panel", "clientNew.save"],
  "lesson-new": ["nav.close", "schedule", "lessonNew.save"],
  payment: ["nav.close", "panel", "payment.save"],
  series: ["nav.close", "client", "nav.next"],
  "series-when": ["nav.back", "series", "nav.next"],
  "series-period": ["nav.back", "series-when", "series.submit"],
};

test("back: every form has its buttons in the top row, the way out first", () => {
  const page = pageDocument();
  assertEquals(
    [...page.querySelectorAll(".screen:has(form)")].map((s) => s.id).sort(),
    Object.keys(FORMS).sort(),
    "the forms of the page",
  );
  for (const [screen, [out, parent, next]] of Object.entries(FORMS)) {
    const row = page.querySelector(`#${screen} > .screen-bar`);
    const controls = [...(row?.querySelectorAll("nav > :is(a, button)") ?? [])];
    const words = controls.map((el) => el.querySelector("[data-t]")?.getAttribute("data-t"));
    assertEquals(words, [out, next], `#${screen}: the top row`);
    const link = backLink(page, screen);
    assertEquals(link.getAttribute("href"), `#${parent}`, `#${screen} href`);
    assertEquals(link.getAttribute("data-action"), "back", `#${screen} data-action`);
    const way = controls.at(-1);
    if (way instanceof HTMLButtonElement) {
      assertEquals(way.type, "submit", `#${screen}: the check submits`);
      assertEquals(way.form, page.querySelector(`#${screen} form`), `#${screen}: its own form`);
    }
  }
  assertEquals(
    page.querySelectorAll('.screen form :is(button:not([type="button"]), a.button)').length,
    0,
    "no way out of a form inside it",
  );
});

test("back: of the screens that are not forms only the client card has «Назад», to the panel", () => {
  const links = [
    ...pageDocument().querySelectorAll('.screen:not(:has(form)) [data-action="back"]'),
  ];
  assertEquals(
    links.map((a) => [
      a.closest(".screen")?.id,
      a.getAttribute("href"),
      a.querySelector("[data-t]")?.getAttribute("data-t"),
      a.parentElement?.firstElementChild === a,
    ]),
    [["client", "#panel", "nav.back", true]],
  );
});

test("back: «Назад» steps back over the history, not to the parent in href", async (root) => {
  start("#panel");
  const router = mount(root, "panel", "series", "series-when");
  router.open("series-when");
  backLink(root, "series-when").click();
  assertEquals(current(root), ["series-when"], "the click itself does not switch screens");
  await nextPopState();
  assertEquals(current(root), ["panel"], "back to where the master came from");
  router.disconnect();
});

test("back: a screen opened first shows its parent in place of itself", (root) => {
  start("#series-when");
  const router = mount(root, "client", "series", "series-when");
  assertEquals(router.canGoBack(), false, "no history of the app");
  const length = history.length;
  backLink(root, "series-when").click();
  assertEquals(current(root), ["series"], "the parent from href");
  assertEquals(history.length, length, "no entry added");
  router.disconnect();
});

test("back: back where the app started, there is no history again", async (root) => {
  start("#series");
  const router = mount(root, "client", "series", "series-when");
  element(root, '#series [data-t="nav.next"]').click();
  assertEquals(current(root), ["series-when"]);
  const length = history.length;
  backLink(root, "series-when").click();
  await nextPopState();
  assertEquals(current(root), ["series"], "a step back over the app's history");
  assertEquals(history.length, length, "a step back adds no entry");
  assertEquals(router.canGoBack(), false, "back where the app started");
  router.disconnect();
});
