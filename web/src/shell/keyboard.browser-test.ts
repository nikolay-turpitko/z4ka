// The bottom bar steps aside while the on-screen keyboard is open: a stand-in
// viewport plays the keyboard, the fields are real.
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, tick } from "../testing/dom.ts";
import { keyboardWatch, type Viewport } from "./keyboard.ts";

class FakeViewport extends EventTarget implements Viewport {
  width = 393;
  height = 767;
  set(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.dispatchEvent(new Event("resize"));
  }
}

const isOpen = (): boolean => document.body.classList.contains("keyboard");

test("keyboard: a text field focused and the viewport shrunk", (root) => {
  const viewport = new FakeViewport();
  const field = h("textarea", {});
  root.append(field);
  const watch = keyboardWatch(document, viewport);
  field.focus();
  assertEquals(isOpen(), false, "focus alone: the keyboard is still on its way");
  viewport.set(393, 483);
  assertEquals(isOpen(), true);
  viewport.set(393, 767);
  assertEquals(isOpen(), false, "closed by the system back, the field still focused");
  watch.disconnect();
});

test("keyboard: the browser's own strip of chrome is no keyboard", (root) => {
  const viewport = new FakeViewport();
  const field = h("input", { type: "search" });
  root.append(field);
  const watch = keyboardWatch(document, viewport);
  field.focus();
  viewport.set(393, 711);
  assertEquals(isOpen(), false);
  watch.disconnect();
});

test("keyboard: a shrunk viewport without a text field is no keyboard", (root) => {
  const viewport = new FakeViewport();
  const date = h("input", { type: "date" });
  root.append(date);
  const watch = keyboardWatch(document, viewport);
  viewport.set(393, 483);
  assertEquals(isOpen(), false, "no focus");
  date.focus();
  assertEquals(isOpen(), false, "a date field opens a picker, not the keyboard");
  watch.disconnect();
});

test("keyboard: the focus leaving the field brings the bar back", async (root) => {
  const viewport = new FakeViewport();
  const field = h("input", { type: "text" });
  const button = h("button", { type: "button" });
  root.append(field, button);
  const watch = keyboardWatch(document, viewport);
  field.focus();
  viewport.set(393, 483);
  assertEquals(isOpen(), true);
  button.focus();
  await tick();
  assertEquals(isOpen(), false);
  watch.disconnect();
});

test("keyboard: a turn of the phone measures the new width afresh", (root) => {
  const viewport = new FakeViewport();
  const field = h("input", { type: "text" });
  root.append(field);
  const watch = keyboardWatch(document, viewport);
  field.focus();
  viewport.set(851, 356);
  assertEquals(isOpen(), false, "landscape, no keyboard: lower, but another width");
  viewport.set(851, 150);
  assertEquals(isOpen(), true);
  watch.disconnect();
});

test("keyboard: disconnect takes the class away", (root) => {
  const viewport = new FakeViewport();
  const field = h("input", { type: "text" });
  root.append(field);
  const watch = keyboardWatch(document, viewport);
  field.focus();
  viewport.set(393, 483);
  watch.disconnect();
  assertEquals(isOpen(), false);
});
