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
