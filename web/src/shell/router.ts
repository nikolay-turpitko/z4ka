// Screens switch here, not by the URL fragment (CSS :target): on an iPhone
// in home-screen mode every fragment navigation (a link to #…, a change of
// location.hash) loads the page again, so a form loses what the master typed
// and the page blinks; history.pushState and history.back() do not.
// So a click on a link to a screen pushes an entry
// and marks the screen current (class "current", static/app.css); the system
// back (popstate) shows the screen of its entry; the first screen comes from
// the address, the panel by default.
//
// The bottom bar (.main-bar) follows the current screen: an item names its
// screen in data-arg-screen; a screen that has no item of its own may name its
// section's item in data-nav. A form, a full-screen dialog, covers the bar
// (static/app.css).
//
// An item of the bar is a jump, not a link: the app's history goes back to the
// entry it started on, the panel, and the item's screen stands right on top of
// it. So the system back from any screen reaches the panel in a few steps and
// leaves the app from there: without the cut every tap of
// the bar would add an entry, and leaving would take the whole trail back.
//
// A screen whose entry is gone from the app's history (a step back from it, a
// jump over it) is left for good: onDrop gets its id, and the page puts its
// form back (leaving a form is its cancel, without a question).
//
// The router also knows whether the app has history of its own: it stamps
// each entry with its depth (history.state), 0 on the entry it starts on,
// one more on each entry it adds. The stamp survives a reload.
//
// The place in a screen is the router's too: before a new entry is added, the
// current one gets its scroll position into its stamp, and a step back returns
// there. The browser's own restoration is off: on a step back to
// an entry with a fragment Chromium, after popstate, scrolls to the section of
// that name, the top of the screen.

import type { Action, ActionContext } from "../bind/bind.ts";

export type Router = {
  // openScreen: jumps to the screen of data-arg-screen (an item of the bar).
  readonly actions: Readonly<Record<"openScreen", Action>>;
  // The id of the screen shown.
  current(): string;
  // The entry before the current one is the app's.
  canGoBack(): boolean;
  // Shows the screen as a link to it does: a new entry, the page at its top.
  open(id: string): void;
  // Shows the screen in place of the current entry, without a new one, the
  // page at its top.
  replace(id: string): void;
  // Shows the screen as an item of the bar does: the history back to the
  // panel's entry, then the screen on top of it (the panel itself: no entry
  // on top). The step back is asynchronous; the screen shows after it.
  jump(id: string): void;
  disconnect(): void;
};

const HOME = "panel";

// scroll — where the screen was when the next entry was added.
type Entry = { readonly depth: number; readonly scroll: number };

function entryOf(state: unknown): Entry | undefined {
  if (
    typeof state === "object" &&
    state !== null &&
    "depth" in state &&
    typeof state.depth === "number" &&
    "scroll" in state &&
    typeof state.scroll === "number"
  ) {
    return { depth: state.depth, scroll: state.scroll };
  }
  return undefined;
}

export type RouterOptions = {
  // A screen left for good; never the screen shown.
  readonly onDrop?: (id: string) => void;
};

// root holds the screens (section.screen) and the links to them.
export function screenRouter(win: Window, root: HTMLElement, options: RouterOptions = {}): Router {
  const { history, location } = win;
  const screens = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>(".screen")];
  const isScreen = (id: string): boolean => screens().some((s) => s.id === id);

  // "page" — the item's own screen, "true" — a screen of its section.
  const markBar = (screen: HTMLElement): void => {
    const own = screen.dataset["nav"] ?? screen.id;
    for (const item of root.querySelectorAll<HTMLButtonElement>(".main-bar > button")) {
      const target = item.dataset["argScreen"];
      if (target === own) {
        item.setAttribute("aria-current", target === screen.id ? "page" : "true");
      } else {
        item.removeAttribute("aria-current");
      }
    }
  };

  let current = HOME;
  const show = (hash: string): void => {
    const id = hash.slice(1);
    current = isScreen(id) ? id : HOME;
    for (const s of screens()) {
      const isCurrent = s.id === current;
      s.classList.toggle("current", isCurrent);
      if (isCurrent) {
        markBar(s);
      }
    }
  };

  history.scrollRestoration = "manual";
  let depth = entryOf(history.state)?.depth ?? 0;
  // The current entry gets the depth and the scroll position; with a url, the
  // entry's address too.
  const stamp = (scroll: number, url?: string): void => {
    const entry: Entry = { depth, scroll };
    history.replaceState(entry, "", url);
  };
  stamp(0);
  show(location.hash);

  // The screen of each entry of the app's history this page has seen, by
  // depth; a gap is an entry it has not (before a reload).
  const trail: (string | undefined)[] = [];
  trail[depth] = current;

  // The screens of the entries past depth leave the trail; those that are not
  // on it any more are dropped, except keep (a jump's target, filled already).
  const cut = (keep?: string): void => {
    const gone = trail.splice(depth + 1);
    for (const id of new Set(gone)) {
      if (id !== undefined && id !== keep && id !== current && !trail.includes(id)) {
        options.onDrop?.(id);
      }
    }
  };

  // left — the scroll position to keep in the entry being left.
  const push = (id: string, left = win.scrollY): void => {
    if (id === current) {
      return;
    }
    stamp(left);
    depth += 1;
    const entry: Entry = { depth, scroll: 0 };
    history.pushState(entry, "", `#${id}`);
    show(`#${id}`);
    trail.splice(depth);
    trail[depth] = current;
    win.scrollTo(0, 0);
  };

  // At the entry the app started on: the panel there, the target on top.
  const jumpFromStart = (id: string, left: number): void => {
    if (current !== HOME) {
      const was = current;
      stamp(left, `#${HOME}`);
      show(`#${HOME}`);
      trail[0] = HOME;
      if (was !== id) {
        options.onDrop?.(was);
      }
      left = 0;
    }
    if (id === HOME) {
      show(`#${HOME}`);
      win.scrollTo(0, left);
    } else {
      push(id, left);
    }
  };

  // The target of a jump while its step back is under way.
  let jumping: string | undefined;

  const controller = new AbortController();
  const { signal } = controller;

  // A click on a link to a screen; a click some handler has taken (a step
  // back of a form, src/shell/back.ts) is left alone.
  const onClick = (event: MouseEvent): void => {
    const target = event.target;
    if (event.defaultPrevented || !(target instanceof Element)) {
      return;
    }
    const href = target.closest("a")?.getAttribute("href") ?? "";
    if (!href.startsWith("#") || !isScreen(href.slice(1))) {
      return;
    }
    event.preventDefault();
    push(href.slice(1));
  };
  root.addEventListener("click", onClick, { signal });

  // The system back or forward; an entry without a stamp is new (an address
  // typed by hand), one deeper than the entry it was opened from.
  const onPopState = (): void => {
    const known = entryOf(history.state);
    if (known === undefined) {
      depth += 1;
      stamp(0);
    } else {
      depth = known.depth;
    }
    const target = jumping;
    jumping = undefined;
    if (target !== undefined && depth === 0) {
      // No show of the start entry's screen: the target follows at once.
      current = isScreen(location.hash.slice(1)) ? location.hash.slice(1) : HOME;
      cut(target);
      jumpFromStart(target, known?.scroll ?? 0);
      return;
    }
    show(location.hash);
    cut();
    trail[depth] = current;
    win.scrollTo(0, known?.scroll ?? 0);
  };
  win.addEventListener("popstate", onPopState, { signal });

  const open = (id: string): void => {
    if (!isScreen(id)) {
      throw new Error(`router: no screen ${JSON.stringify(id)}`);
    }
    push(id);
  };

  const jump = (id: string): void => {
    if (!isScreen(id)) {
      throw new Error(`router: no screen ${JSON.stringify(id)}`);
    }
    if (jumping !== undefined) {
      jumping = id;
      return;
    }
    if (id === current) {
      return;
    }
    if (depth === 0) {
      jumpFromStart(id, win.scrollY);
      return;
    }
    jumping = id;
    history.go(-depth);
  };

  return {
    actions: { openScreen: (ctx: ActionContext) => jump(ctx.args["screen"] ?? "") },
    current: () => current,
    canGoBack: () => depth > 0,
    open,
    replace: (id) => {
      const was = current;
      stamp(0, `#${id}`);
      show(`#${id}`);
      trail[depth] = current;
      if (was !== current && !trail.includes(was)) {
        options.onDrop?.(was);
      }
      win.scrollTo(0, 0);
    },
    jump,
    disconnect: () => controller.abort(),
  };
}
