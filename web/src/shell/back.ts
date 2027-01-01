// «Отмена» and «Назад» of a form: the same step back as the system back.
// The router knows whether the app has history of its own: with it, the
// action steps back (history.back()); without it, the parent in the link's
// href shows in place of the current entry (router.replace), so the system
// back does not return to the screen just left.
import type { Action, ActionContext } from "../bind/bind.ts";
import type { Router } from "./router.ts";

export function screenBack(
  win: Window,
  router: Router,
): { readonly actions: Readonly<Record<"back", Action>> } {
  // The link's href is its parent: the screen to show when a step back has
  // nowhere to go.
  function back(ctx: ActionContext): void {
    ctx.event.preventDefault();
    const href = ctx.element.getAttribute("href") ?? "";
    if (!href.startsWith("#")) {
      throw new Error(`back: the link's href is not a screen: ${JSON.stringify(href)}`);
    }
    if (router.canGoBack()) {
      win.history.back();
    } else {
      router.replace(href.slice(1));
    }
  }

  return { actions: { back } };
}
