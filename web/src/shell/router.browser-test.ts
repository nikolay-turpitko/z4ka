// The screens of static/index.html switched by the router: links push an
// entry instead of a fragment navigation, the system back shows the entry's
// screen. Driven on the real history and location of the test page; each
// test starts on an entry the app has not stamped yet, as a freshly opened
// page does.
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, throwsWith, until } from "../testing/dom.ts";
import { pageElement } from "../testing/page.ts";
import { type Router, screenRouter } from "./router.ts";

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
  return screenRouter(window, root);
}

// mount, and the screens dropped, in order.
function mountDropping(root: HTMLElement, ...ids: string[]): { router: Router; dropped: string[] } {
  for (const id of ids) {
    root.append(pageElement(id));
  }
  const dropped: string[] = [];
  const router = screenRouter(window, root, { onDrop: (id) => dropped.push(id) });
  return { router, dropped };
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

// A link on the card to #series, as «Задать график» will be; the card has
// no way into the schedule yet, so the test puts one there.
function seriesLink(root: HTMLElement): HTMLElement {
  const card = element(root, "#client");
  const found = card.querySelector<HTMLElement>('a[href="#series"]');
  if (found !== null) {
    return found;
  }
  const link = h("a", { href: "#series" });
  card.append(link);
  return link;
}

// Clicks el; tells whether the click's default action was cancelled.
function click(el: HTMLElement): boolean {
  let prevented = false;
  const seen = (event: Event): void => {
    prevented = event.defaultPrevented;
  };
  window.addEventListener("click", seen, { once: true });
  el.click();
  return prevented;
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

test("router: the first screen comes from the address", (root) => {
  start("#series");
  const router = mount(root, "panel", "client", "series");
  assertEquals(current(root), ["series"]);
  assertEquals(router.canGoBack(), false, "no history of the app");
  router.disconnect();
});

test("router: without a screen in the address, the panel", (root) => {
  start("#nowhere");
  const router = mount(root, "panel", "client", "series");
  assertEquals(current(root), ["panel"]);
  router.disconnect();
});

test("router: a link to a screen pushes an entry, not a fragment navigation", (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  const length = history.length;
  assertEquals(click(seriesLink(root)), true, "the link's own navigation is cancelled");
  assertEquals(current(root), ["series"]);
  assertEquals(location.hash, "#series", "the address");
  assertEquals(history.length, length + 1, "one entry added");
  assertEquals(router.canGoBack(), true, "history of the app");
  router.disconnect();
});

test("router: a new screen opens from its top", (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  root.style.minBlockSize = "5000px";
  window.scrollTo(0, 1000);
  click(seriesLink(root));
  assertEquals(window.scrollY, 0);
  router.disconnect();
});

test("router: replace opens the screen from its top too", (root) => {
  start("#series");
  const router = mount(root, "client", "series");
  root.style.minBlockSize = "5000px";
  window.scrollTo(0, 1000);
  router.replace("client");
  assertEquals(window.scrollY, 0);
  router.disconnect();
});

test("router: the browser's own scroll restoration is off", (root) => {
  start("#client");
  history.scrollRestoration = "auto";
  const router = mount(root, "client");
  assertEquals(history.scrollRestoration, "manual");
  router.disconnect();
});

test("router: a step back returns to the place the screen was left at", async (root) => {
  start("#client");
  // Without the browser's help, which is not reliable (router.ts).
  history.scrollRestoration = "manual";
  const router = mount(root, "client", "series");
  root.style.minBlockSize = "5000px";
  for (const place of [3000, 1000]) {
    window.scrollTo(0, place);
    click(seriesLink(root));
    assertEquals(window.scrollY, 0);
    const popped = nextPopState();
    history.back();
    await popped;
    assertEquals(window.scrollY, place);
  }
  router.disconnect();
});

test("router: the system back shows the screen it came from", async (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  click(seriesLink(root));
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(current(root), ["client"]);
  assertEquals(router.canGoBack(), false, "back where the app started");
  router.disconnect();
});

test("router: an address changed by hand shows its screen and counts as history", async (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  const popped = nextPopState();
  location.hash = "#series";
  await popped;
  assertEquals(current(root), ["series"]);
  assertEquals(router.canGoBack(), true);
  router.disconnect();
});

test("router: a reloaded page keeps its history", (root) => {
  start("#client");
  const before = mount(root, "client", "series");
  click(seriesLink(root));
  before.disconnect();
  const router = screenRouter(window, root);
  assertEquals(current(root), ["series"]);
  assertEquals(router.canGoBack(), true);
  router.disconnect();
});

test("router: replace shows the screen in place of the current entry", (root) => {
  start("#series");
  const router = mount(root, "client", "series");
  const length = history.length;
  router.replace("client");
  assertEquals(current(root), ["client"]);
  assertEquals(location.hash, "#client", "the address");
  assertEquals(history.length, length, "no entry added");
  assertEquals(router.canGoBack(), false, "still no history of the app");
  router.disconnect();
});

test("router: the link to the screen already shown adds nothing", (root) => {
  start("#schedule");
  const router = mount(root, "schedule");
  const link = h("a", { href: "#schedule" });
  root.append(link);
  const length = history.length;
  assertEquals(click(link), true, "cancelled");
  assertEquals(history.length, length, "no entry added");
  assertEquals(router.canGoBack(), false);
  router.disconnect();
});

test("router: a link to no screen keeps its own navigation", async (root) => {
  start("#client");
  const router = mount(root, "client");
  const elsewhere = h("a", { href: "#nowhere" });
  root.append(elsewhere);
  const popped = nextPopState();
  assertEquals(click(elsewhere), false, "not cancelled");
  await popped;
  assertEquals(location.hash, "#nowhere");
  router.disconnect();
});

test("router: a click another handler has taken is left alone", (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  const link = seriesLink(root);
  link.addEventListener("click", (event) => event.preventDefault());
  const length = history.length;
  click(link);
  assertEquals(current(root), ["client"]);
  assertEquals(history.length, length, "no entry added");
  router.disconnect();
});

test("router: open shows a screen from code as a link does, with its own entry", async (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  const length = history.length;
  router.open("series");
  assertEquals(current(root), ["series"]);
  assertEquals(location.hash, "#series", "the address names the screen");
  assertEquals(history.length, length + 1, "one entry more");
  assertEquals(router.canGoBack(), true, "the app has history");
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(current(root), ["client"], "the step back returns where it was opened");
  assertEquals(router.canGoBack(), false);
  router.disconnect();
});

test("router: open of the current screen adds no entry", (root) => {
  start("#series");
  const router = mount(root, "client", "series");
  const length = history.length;
  router.open("series");
  assertEquals(current(root), ["series"]);
  assertEquals(history.length, length, "no entry");
  assertEquals(router.canGoBack(), false);
  router.disconnect();
});

test("router: open of an unknown screen is a program error and moves nothing", (root) => {
  start("#client");
  const router = mount(root, "client", "series");
  throwsWith(() => router.open("nowhere"), "nowhere");
  assertEquals(current(root), ["client"]);
  assertEquals(location.hash, "#client");
  router.disconnect();
});

test("router: a jump goes back to the start entry and puts the screen on it", async (root) => {
  start("#panel");
  const router = mount(root, "panel", "client", "series", "schedule");
  router.open("client");
  router.open("series");
  router.jump("schedule");
  await until(() => current(root).join() === "schedule", "the schedule");
  assertEquals(location.hash, "#schedule");
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(current(root), ["panel"], "one step back to the panel");
  assertEquals(router.canGoBack(), false, "the next back leaves the app");
  router.disconnect();
});

test("router: a jump to the panel is the start entry itself", async (root) => {
  start("#panel");
  const router = mount(root, "panel", "client", "series");
  router.open("client");
  router.open("series");
  router.jump("panel");
  await until(() => current(root).join() === "panel", "the panel");
  assertEquals(router.canGoBack(), false);
  router.disconnect();
});

test("router: a jump from a start elsewhere puts the panel under the screen", async (root) => {
  start("#client");
  const router = mount(root, "panel", "client", "schedule");
  router.jump("schedule");
  assertEquals(current(root), ["schedule"]);
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(current(root), ["panel"], "the panel in place of the start");
  assertEquals(router.canGoBack(), false);
  router.disconnect();
});

test("router: a jump of the screen shown does nothing", (root) => {
  start("#schedule");
  const router = mount(root, "panel", "schedule");
  const length = history.length;
  router.jump("schedule");
  assertEquals(current(root), ["schedule"]);
  assertEquals(history.length, length);
  router.disconnect();
});

test("router: a second jump while the first steps back takes its place", async (root) => {
  start("#panel");
  const router = mount(root, "panel", "client", "series", "schedule", "settings");
  router.open("client");
  router.open("series");
  router.jump("schedule");
  router.jump("settings");
  await until(() => current(root).join() === "settings", "the settings");
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(current(root), ["panel"]);
  assertEquals(router.canGoBack(), false);
  router.disconnect();
});

test("router: a step back drops the screen left, not the one it returns to", async (root) => {
  start("#panel");
  const { router, dropped } = mountDropping(root, "panel", "series", "series-when");
  router.open("series");
  router.open("series-when");
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(dropped, ["series-when"], "step 1 keeps what was typed");
  router.disconnect();
});

test("router: a jump drops every screen it goes over, not its target", async (root) => {
  start("#panel");
  const { router, dropped } = mountDropping(root, "panel", "client", "series", "lesson-new");
  router.open("lesson-new");
  router.open("series");
  router.jump("lesson-new");
  await until(() => current(root).join() === "lesson-new", "the new lesson");
  assertEquals(dropped, ["series"]);
  router.disconnect();
});

test("router: a jump drops the screen the app started on, the panel taking its place", (root) => {
  start("#client-new");
  const { router, dropped } = mountDropping(root, "panel", "client-new", "schedule");
  router.jump("schedule");
  assertEquals(dropped, ["client-new"]);
  router.disconnect();
});

test("router: openScreen of the bar is a jump", async (root) => {
  start("#panel");
  const router = mount(root, "panel", "client", "schedule");
  router.open("client");
  const button = h("button", { type: "button" });
  await router.actions["openScreen"]?.({
    args: { screen: "schedule" },
    key: undefined,
    event: new Event("click"),
    element: button,
  });
  await until(() => current(root).join() === "schedule", "the schedule");
  const popped = nextPopState();
  history.back();
  await popped;
  assertEquals(current(root), ["panel"], "the card is gone from the history");
  router.disconnect();
});
