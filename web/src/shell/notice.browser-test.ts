// The short message at the bottom of the window: shown by a class, gone by
// itself, a second one starts the time anew.
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, until } from "../testing/dom.ts";
import { pageElement } from "../testing/page.ts";
import { notice } from "./notice.ts";

test("notice: shows at once and goes by itself", async (root) => {
  const el = h("div", { class: "snackbar" });
  root.append(el);
  const show = notice(el, 30);
  assertEquals(el.classList.contains("active"), false);
  show();
  assertEquals(el.classList.contains("active"), true);
  await until(() => !el.classList.contains("active"), "gone");
});

test("notice: a touch closes it, another one shows it again", (root) => {
  const el = h("div", { class: "snackbar" });
  root.append(el);
  const show = notice(el, 10_000);
  show();
  el.click();
  assertEquals(el.classList.contains("active"), false);
  show();
  assertEquals(el.classList.contains("active"), true);
  el.click();
});

test("notice: the page has the message of a mark taken off, for a screen reader too", () => {
  const el = pageElement("unmarked");
  assertEquals(el.classList.contains("snackbar"), true);
  assertEquals(el.getAttribute("role"), "status");
  assertEquals(el.getAttribute("data-t"), "notice.unmarked");
});

test("notice: the page says what is owed after a payment cancelled or a block removed", () => {
  for (const id of ["payment-voided", "block-removed"]) {
    const el = pageElement(id);
    assertEquals(el.classList.contains("snackbar"), true, id);
    assertEquals(el.getAttribute("role"), "status", id);
    assertEquals(
      [...el.querySelectorAll("[data-show]")].map((e) => e.getAttribute("data-show")),
      ["client.hasDebt", "client.hasDebtMoney", "client.isAwaiting", "client.isSettled"],
      id,
    );
  }
});
