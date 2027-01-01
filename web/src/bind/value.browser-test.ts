import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, throwsWith } from "../testing/dom.ts";
import { connect } from "./bind.ts";

const catalog = new Map<string, string>();

function field<T extends Element>(root: Element, selector: string, type: new () => T): T {
  const el = root.querySelector(selector);
  if (!(el instanceof type)) {
    throw new Error(`no ${selector}`);
  }
  return el;
}

const text = (root: Element) => field(root, "input[name=alias]", HTMLInputElement);

// The master edits a field: the value changes and the browser says so.
function edit(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string): void {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

test("data-value: text fields, textarea and select take the view value", (root) => {
  root.append(
    h("input", { name: "alias", "data-value": "alias" }),
    h("input", { name: "amount", type: "number", "data-value": "amount" }),
    h("input", { name: "id", type: "hidden", "data-value": "id" }),
    h("textarea", { name: "note", "data-value": "note" }),
    h(
      "select",
      { name: "via", "data-value": "via" },
      h("option", { value: "cash" }, "наличные"),
      h("option", { value: "card" }, "карта"),
    ),
  );
  const ui = connect(root, { catalog });
  ui.render({ alias: "Маша", amount: 500, id: "c1", note: "в\nдве строки", via: "card" });
  assertEquals(text(root).value, "Маша");
  assertEquals(field(root, "[name=amount]", HTMLInputElement).value, "500");
  assertEquals(field(root, "[name=id]", HTMLInputElement).value, "c1");
  assertEquals(field(root, "textarea", HTMLTextAreaElement).value, "в\nдве строки");
  assertEquals(field(root, "select", HTMLSelectElement).value, "card");

  ui.render({ alias: "Маша К.", amount: 0, id: "c1", note: "", via: "cash" });
  assertEquals(text(root).value, "Маша К.");
  assertEquals(field(root, "[name=amount]", HTMLInputElement).value, "0");
  assertEquals(field(root, "textarea", HTMLTextAreaElement).value, "");
  assertEquals(field(root, "select", HTMLSelectElement).value, "cash");
});

test("data-value: a checkbox takes a flag", (root) => {
  root.append(h("input", { type: "checkbox", name: "paid", "data-value": "paid" }));
  const ui = connect(root, { catalog });
  const box = field(root, "input", HTMLInputElement);
  ui.render({ paid: true });
  assertEquals(box.checked, true);
  ui.render({ paid: false });
  assertEquals(box.checked, false);
  throwsWith(() => ui.render({ paid: "yes" }), "a flag must be a boolean");
});

test("data-value: a field the master changed keeps their value", (root) => {
  root.append(
    h("input", { name: "alias", "data-value": "alias" }),
    h("input", { type: "checkbox", name: "paid", "data-value": "paid" }),
  );
  const ui = connect(root, { catalog });
  ui.render({ alias: "Маша", paid: false });
  edit(text(root), "Маша К.");
  const box = field(root, "[name=paid]", HTMLInputElement);
  box.click();

  ui.render({ alias: "Мария", paid: false });
  assertEquals(text(root).value, "Маша К.");
  assertEquals(box.checked, true);
  ui.render({ alias: "Маша", paid: false });
  assertEquals(text(root).value, "Маша К.", "still the master's, whatever the view says");
});

test("data-value: a field in focus is not overwritten until it loses focus", (root) => {
  root.append(h("input", { name: "alias", "data-value": "alias" }), h("button", {}, "x"));
  const ui = connect(root, { catalog });
  ui.render({ alias: "Маша" });
  const input = text(root);
  input.focus();
  input.setSelectionRange(1, 3);

  ui.render({ alias: "Мария" });
  assertEquals(input.value, "Маша");
  assertEquals([input.selectionStart, input.selectionEnd], [1, 3], "selection untouched");

  root.querySelector("button")?.focus();
  ui.render({ alias: "Мария" });
  assertEquals(input.value, "Мария");
});

test("data-value: the first render does not overwrite a field in focus either", (root) => {
  root.append(h("input", { name: "alias", "data-value": "alias" }));
  const ui = connect(root, { catalog });
  text(root).focus();
  ui.render({ alias: "Маша" });
  assertEquals(text(root).value, "");
  text(root).blur();
  ui.render({ alias: "Маша" });
  assertEquals(text(root).value, "Маша");
});

test("data-value: the master's value is submitted", (root) => {
  const got: unknown[] = [];
  const form = h(
    "form",
    { "data-submit": "save" },
    h("input", { name: "alias", "data-value": "alias" }),
  );
  root.append(form);
  const ui = connect(root, { catalog, submits: { save: (fields) => void got.push(fields) } });
  ui.render({ alias: "Маша" });
  edit(text(root), "Маша К.");
  if (form instanceof HTMLFormElement) {
    form.requestSubmit();
  }
  assertEquals(got, [{ alias: "Маша К." }]);
});

test("data-value: list rows keep their fields by key, edits included", (root) => {
  root.append(
    h(
      "ul",
      { "data-list": "clients" },
      h(
        "template",
        { "data-key": "id" },
        h("li", {}, h("input", { name: "alias", "data-value": "alias" })),
      ),
    ),
  );
  const ui = connect(root, { catalog });
  const a = { id: "a", alias: "Кира" };
  const b = { id: "b", alias: "Боря" };
  ui.render({ clients: [a, b] });
  const [ia, ib] = root.querySelectorAll("input");
  if (ia === undefined || ib === undefined) {
    throw new Error("no rows");
  }
  edit(ib, "Борис");
  ib.focus();

  ui.render({ clients: [b, { id: "a", alias: "Анна" }] });
  assertEquals(
    [...root.querySelectorAll("input")].map((i) => i.value),
    ["Борис", "Анна"],
  );
  assertEquals(document.activeElement, ib);
});

test("data-value: the view must fit the field", (root) => {
  root.append(
    h("input", { name: "alias", "data-value": "alias" }),
    h("input", { name: "amount", type: "number", "data-value": "amount" }),
    h("select", { name: "via", "data-value": "via" }, h("option", { value: "cash" }, "наличные")),
  );
  const ui = connect(root, { catalog });
  const ok = { alias: "Маша", amount: 1, via: "cash" };
  ui.render(ok);
  throwsWith(() => ui.render({ ...ok, alias: true }), "text must be a string");
  throwsWith(() => ui.render({ ...ok, alias: null }), "text must be a string");
  throwsWith(() => ui.render({ amount: 1, via: "cash" }), 'the view has no "alias"');
  throwsWith(() => ui.render({ ...ok, amount: "много" }), 'does not take "много"');
  throwsWith(() => ui.render({ ...ok, via: "card" }), 'does not take "card"');
});

test("data-value: only on a form field that holds one value", (root) => {
  for (const el of [
    h("div", { "data-value": "x" }),
    h("input", { type: "radio", name: "r", "data-value": "x" }),
    h("input", { type: "file", "data-value": "x" }),
    h("input", { type: "submit", "data-value": "x" }),
    h("input", { type: "image", "data-value": "x" }),
    h("input", { type: "reset", "data-value": "x" }),
    h("input", { type: "button", "data-value": "x" }),
    h("select", { multiple: "", "data-value": "x" }),
    h("button", { "data-value": "x" }),
  ]) {
    root.replaceChildren(el);
    throwsWith(() => connect(root, { catalog }), "data-value");
  }
  root.replaceChildren(h("input", { "data-value": "a b" }));
  throwsWith(() => connect(root, { catalog }), "is not a path");
});

function form(...children: Node[]): HTMLFormElement {
  const f = h("form", {}, ...children);
  if (!(f instanceof HTMLFormElement)) {
    throw new Error("not a form");
  }
  return f;
}

test("reset: the fields under the element take the view value again, focus or not", (root) => {
  const f = form(
    h("input", { name: "alias", "data-value": "alias" }),
    h("input", { type: "checkbox", name: "paid", "data-value": "paid" }),
    h("textarea", { name: "note", "data-value": "note" }),
  );
  root.append(f, h("input", { name: "other", "data-value": "other" }));
  const ui = connect(root, { catalog });
  ui.render({ alias: "Маша", paid: false, other: "x", note: "" });
  const note = field(root, "textarea", HTMLTextAreaElement);
  edit(note, "заметка");
  edit(text(root), "Маша К.");
  field(root, "[name=paid]", HTMLInputElement).click();
  const other = field(root, "[name=other]", HTMLInputElement);
  edit(other, "y");
  text(root).focus();

  ui.reset(f);
  ui.render({ alias: "Мария", paid: false, other: "x", note: "" });
  assertEquals(note.value, "");
  assertEquals(text(root).value, "Мария");
  assertEquals(field(root, "[name=paid]", HTMLInputElement).checked, false);
  assertEquals(other.value, "y", "a field outside the element stays the master's");

  edit(text(root), "Маруся");
  ui.render({ alias: "Мария", paid: false, other: "x", note: "" });
  assertEquals(text(root).value, "Маруся", "reset is once: the next edit is kept again");
});

test("reset: on a field itself", (root) => {
  root.append(h("input", { name: "alias", "data-value": "alias" }));
  const ui = connect(root, { catalog });
  ui.render({ alias: "Маша" });
  edit(text(root), "Маша К.");
  ui.reset(text(root));
  ui.render({ alias: "Маша" });
  assertEquals(text(root).value, "Маша");
});

test("reset: form.reset() and a reset button hand the fields back to the view", (root) => {
  const f = form(
    h("input", { name: "alias", "data-value": "alias", value: "из разметки" }),
    h("button", { type: "reset" }),
  );
  root.append(f);
  const ui = connect(root, { catalog });
  ui.render({ alias: "Маша" });
  edit(text(root), "Маша К.");

  f.querySelector("button")?.click();
  assertEquals(text(root).value, "из разметки", "until the next render: the markup default");
  ui.render({ alias: "Маша" });
  assertEquals(text(root).value, "Маша");

  edit(text(root), "Маша К.");
  f.reset();
  ui.render({ alias: "Маша" });
  assertEquals(text(root).value, "Маша");
});
