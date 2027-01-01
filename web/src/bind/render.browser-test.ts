import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, mutations, throwsWith } from "../testing/dom.ts";
import { connect } from "./bind.ts";

const catalog = new Map([
  ["hello.title", "Здравствуйте!"],
  ["search.hint", "Поиск"],
  ["bold", "<b>жирный</b>"],
]);

test("data-t: text and attributes from the catalog", (root) => {
  root.append(
    h("h1", { "data-t": "hello.title" }),
    h("input", { "data-t-placeholder": "search.hint", "data-t-aria-label": "search.hint" }),
  );
  connect(root, { catalog }).render({});
  assertEquals(root.querySelector("h1")?.textContent, "Здравствуйте!");
  const input = root.querySelector("input");
  assertEquals(input?.getAttribute("placeholder"), "Поиск");
  assertEquals(input?.getAttribute("aria-label"), "Поиск");
});

test("data-t: a missing key stays visible as data-missing", (root) => {
  root.append(h("p", { "data-t": "no.such", "data-t-title": "nor.this" }));
  connect(root, { catalog }).render({});
  const p = root.querySelector("p");
  assertEquals(p?.textContent, "");
  assertEquals(p?.getAttribute("data-missing"), "no.such nor.this");
  assertEquals(p?.hasAttribute("title"), false);
});

test("data-t, data-field: text is text, never markup", (root) => {
  root.append(h("p", { "data-t": "bold" }), h("p", { "data-field": "name" }));
  connect(root, { catalog }).render({ name: "<i>x</i>" });
  assertEquals(root.querySelector("b, i"), null);
  assertEquals(root.textContent, "<b>жирный</b><i>x</i>");
});

test("data-field: strings and numbers, paths through objects", (root) => {
  root.append(h("p", { "data-field": "client.alias" }), h("p", { "data-field": "client.left" }));
  connect(root, { catalog }).render({ client: { alias: "Маша", left: 2 } });
  assertEquals(
    [...root.children].map((el) => el.textContent),
    ["Маша", "2"],
  );
});

test("data-show, data-hide: the hidden attribute by a boolean", (root) => {
  root.append(h("p", { "data-show": "isDebtor" }), h("p", { "data-hide": "isDebtor" }));
  const ui = connect(root, { catalog });
  const hidden = () => [...root.children].map((el) => el.hasAttribute("hidden"));
  ui.render({ isDebtor: true });
  assertEquals(hidden(), [false, true]);
  ui.render({ isDebtor: false });
  assertEquals(hidden(), [true, false]);
});

test("data-attr: string sets, true sets empty, false/null/absent remove", (root) => {
  root.append(h("button", { "data-attr-disabled": "off", "data-attr-aria-label": "label" }));
  const ui = connect(root, { catalog });
  const button = root.querySelector("button");
  ui.render({ off: true, label: "Оплатить" });
  assertEquals(button?.getAttribute("disabled"), "");
  assertEquals(button?.getAttribute("aria-label"), "Оплатить");
  ui.render({ off: false, label: null });
  assertEquals(button?.hasAttribute("disabled"), false);
  assertEquals(button?.hasAttribute("aria-label"), false);
  ui.render({ off: true });
  assertEquals(button?.hasAttribute("aria-label"), false);
});

test("data-class: a class by a boolean, other classes kept", (root) => {
  root.append(h("li", { class: "row", "data-class-debtor": "isDebtor" }));
  const ui = connect(root, { catalog });
  const li = root.querySelector("li");
  ui.render({ isDebtor: true });
  assertEquals(li?.className, "row debtor");
  ui.render({ isDebtor: false });
  assertEquals(li?.className, "row");
});

test("data-cloak: removed by the first render", (root) => {
  root.setAttribute("data-cloak", "");
  root.append(h("p", { "data-cloak": "" }));
  const ui = connect(root, { catalog });
  assertEquals(root.querySelectorAll("[data-cloak]").length, 1);
  ui.render({});
  assertEquals(
    root.hasAttribute("data-cloak") || root.querySelector("[data-cloak]") !== null,
    false,
  );
});

test("render is idempotent: the same view changes nothing", (root) => {
  root.append(
    h("h1", { "data-t": "hello.title", "data-cloak": "" }),
    h("p", { "data-field": "name", "data-show": "on", "data-class-on": "on" }),
    h("p", { "data-hide": "on", "data-attr-title": "name", "data-t-aria-label": "no.such" }),
  );
  const ui = connect(root, { catalog });
  const view = { name: "Маша", on: true };
  ui.render(view);
  assertEquals(
    mutations(root, () => ui.render(view)),
    0,
  );
  assertEquals(
    mutations(root, () => ui.render({ ...view })),
    0,
  );
});

test("connect: an attribute that is not a name is an error", (root) => {
  for (const [name, value] of [
    ["data-field", "debt > 0"],
    ["data-show", "!isDebtor"],
    ["data-t", "a..b"],
    ["data-attr-title", "items[0]"],
    ["data-class-x", "fmt(x)"],
  ] as const) {
    root.replaceChildren(h("p", { [name]: value }));
    throwsWith(() => connect(root, { catalog }), value);
  }
});

test("connect: event handler and srcdoc attributes are refused", (root) => {
  for (const name of ["data-attr-onclick", "data-t-onload", "data-attr-srcdoc"]) {
    root.replaceChildren(h("p", { [name]: "x" }));
    throwsWith(() => connect(root, { catalog }), name);
  }
});

test("connect: text replaces children, so an element with children is refused", (root) => {
  root.append(h("p", { "data-field": "x" }, h("b")));
  throwsWith(() => connect(root, { catalog }), "data-field");
});

test("connect: text from two sources is refused", (root) => {
  root.append(h("p", { "data-field": "x", "data-t": "hello.title" }));
  throwsWith(() => connect(root, { catalog }), "data-t");
});

test("render: a missing field or a wrong type is an error naming the path", (root) => {
  root.append(h("p", { "data-field": "client.alias" }));
  const ui = connect(root, { catalog });
  throwsWith(() => ui.render({ client: {} }), "client.alias");
  throwsWith(() => ui.render({ client: { alias: true } }), "client.alias");
  root.replaceChildren(h("p", { "data-show": "on" }));
  const ui2 = connect(root, { catalog });
  throwsWith(() => ui2.render({ on: 1 }), "on");
  throwsWith(() => ui2.render({}), "on");
});
