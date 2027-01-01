// The common part of an appearance axis (src/shell/look.ts): the choice kept
// in localStorage, the radio marked at the start, the class on <html> taken
// from the axis's set. The text size and the density are two axes of this.
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, throwsWith } from "../testing/dom.ts";
import {
  type LookAxis,
  type LookControl,
  type LookMemory,
  localLookMemory,
  lookControl,
  markLookChoice,
  parseLookChoice,
} from "./look.ts";

// A made-up axis with the parts of a real one: a class for one choice and no
// class for the default.
type Choice = "plain" | "dense";
const AXIS: LookAxis<Choice> = {
  name: "look",
  action: "setLook",
  choices: ["plain", "dense"],
  fallback: "plain",
  classes: { plain: null, dense: "look-dense" },
};

function pick(control: LookControl<Choice>, root: HTMLElement, look: string): void {
  control.set({ args: { look }, key: undefined, event: new Event("change"), element: root });
}

function memory(saved: string | null): LookMemory & { readonly saved: () => string | null } {
  let value = saved;
  return {
    load: () => value,
    save: (choice) => {
      value = choice;
    },
    saved: () => value,
  };
}

test("look: nothing kept — the default and its class, no other", (root) => {
  root.classList.add("look-dense");
  const control = lookControl(root, AXIS, memory(null));
  assertEquals(control.choice(), "plain");
  assertEquals(root.classList.contains("look-dense"), false, "the class of the axis is gone");
});

test("look: a choice puts its class at once, drops the axis's other and is kept", (root) => {
  const kept = memory(null);
  const control = lookControl(root, AXIS, kept);
  pick(control, root, "dense");
  assertEquals(root.classList.contains("look-dense"), true);
  assertEquals(kept.saved(), "dense");
  pick(control, root, "plain");
  assertEquals(root.classList.contains("look-dense"), false, "the default has no class");
  assertEquals(kept.saved(), "plain");
});

test("look: an unknown choice is a program error and changes nothing", (root) => {
  const kept = memory(null);
  const control = lookControl(root, AXIS, kept);
  pick(control, root, "dense");
  throwsWith(() => pick(control, root, "dark"), "setLook: unknown look");
  throwsWith(() => pick(control, root, "Dense"), "setLook: unknown look");
  assertEquals(root.classList.contains("look-dense"), true, "still dense");
  assertEquals([control.choice(), kept.saved()], ["dense", "dense"]);
});

test("look: a kept choice starts with its class and is the checked one", (root) => {
  root.append(
    h(
      "fieldset",
      {},
      h("label", {}, h("input", { type: "radio", name: "look", value: "plain" })),
      h("label", {}, h("input", { type: "radio", name: "look", value: "dense" })),
    ),
  );
  const control = lookControl(root, AXIS, memory("dense"));
  markLookChoice(root, "look", control.choice());
  assertEquals(root.classList.contains("look-dense"), true);
  assertEquals(
    [...root.querySelectorAll<HTMLInputElement>('input[name="look"]')].map((r) => r.checked),
    [false, true],
    "only «dense» is checked",
  );
});

test("look: a kept value it does not know — the default", (root) => {
  const control = lookControl(root, AXIS, memory("thick"));
  assertEquals(control.choice(), "plain");
  assertEquals(root.classList.contains("look-dense"), false);
});

test("parseLookChoice: the axis's choices and nothing else", () => {
  assertEquals(
    ["plain", "dense", "", "Dense", "normal"].map((raw) => parseLookChoice(AXIS, raw)),
    ["plain", "dense", null, null, null],
  );
});

test("localLookMemory: keeps the choice under the axis's key", () => {
  const key = "z4ka.test-look";
  const kept = localLookMemory(localStorage, key);
  try {
    kept.save("dense");
    assertEquals(localLookMemory(localStorage, key).load(), "dense", "read by another");
  } finally {
    localStorage.removeItem(key);
  }
  assertEquals(kept.load(), null, "nothing left");
});

test("localLookMemory: a Storage that throws keeps nothing and breaks nothing", (root) => {
  const blocked = {
    getItem(): string | null {
      throw new DOMException("blocked", "SecurityError");
    },
    setItem(): void {
      throw new DOMException("blocked", "SecurityError");
    },
  };
  const kept = localLookMemory(blocked, "k");
  assertEquals(kept.load(), null);
  kept.save("dense");
  const control = lookControl(root, AXIS, kept);
  pick(control, root, "dense");
  assertEquals(root.classList.contains("look-dense"), true, "dense for the session");
});

test("look: a kept default is checked even when the markup checks another", (root) => {
  root.append(
    h(
      "fieldset",
      {},
      h("label", {}, h("input", { type: "radio", name: "look", value: "plain" })),
      h("label", {}, h("input", { type: "radio", name: "look", value: "dense", checked: "" })),
    ),
  );
  markLookChoice(root, "look", "plain");
  assertEquals(
    [...root.querySelectorAll<HTMLInputElement>('input[name="look"]')].map((r) => r.checked),
    [true, false],
    "only «plain» is checked",
  );
});
