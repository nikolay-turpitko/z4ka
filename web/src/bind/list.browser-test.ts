import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, mutations, throwsWith } from "../testing/dom.ts";
import { connect } from "./bind.ts";

const catalog = new Map([
  ["row.pay", "Оплатить"],
  ["pick", "Выберите клиента"],
]);

function listMarkup(): HTMLElement {
  return h(
    "ul",
    { "data-list": "clients" },
    h(
      "template",
      { "data-key": "id" },
      h(
        "li",
        { "data-class-debtor": "isDebtor" },
        h("span", { "data-field": "alias" }),
        h("input", { "data-attr-aria-label": "alias" }),
        h("button", { "data-t": "row.pay" }),
      ),
    ),
  );
}

const client = (id: string, isDebtor = false) => ({ id, alias: `alias-${id}`, isDebtor });
const rows = (root: HTMLElement) => [...root.querySelectorAll("li")];
const aliases = (root: HTMLElement) =>
  rows(root).map((li) => li.querySelector("span")?.textContent);

test("data-list: a row per item, paths relative to the item", (root) => {
  root.append(listMarkup());
  connect(root, { catalog }).render({ clients: [client("a", true), client("b")] });
  assertEquals(aliases(root), ["alias-a", "alias-b"]);
  assertEquals(
    rows(root).map((li) => li.className),
    ["debtor", ""],
  );
  assertEquals(rows(root)[0]?.querySelector("button")?.textContent, "Оплатить");
});

test("data-list: rows are reused by key, ordered by the array, removed when gone", (root) => {
  root.append(listMarkup());
  const ui = connect(root, { catalog });
  ui.render({ clients: [client("a"), client("b"), client("c")] });
  const [a, b, c] = rows(root);
  ui.render({ clients: [client("c"), client("a"), client("d")] });
  assertEquals(aliases(root), ["alias-c", "alias-a", "alias-d"]);
  const [c2, a2] = rows(root);
  assertEquals([c2 === c, a2 === a, b?.isConnected], [true, true, false]);
  ui.render({ clients: [] });
  assertEquals(rows(root).length, 0);
  assertEquals(root.querySelector("template") !== null, true);
});

test("data-list: the same list changes nothing", (root) => {
  root.append(listMarkup());
  const ui = connect(root, { catalog });
  const view = { clients: [client("a", true), client("b")] };
  ui.render(view);
  assertEquals(
    mutations(root, () => ui.render(view)),
    0,
  );
});

test("data-list: focus inside a row survives a reorder", (root) => {
  root.append(listMarkup());
  const ui = connect(root, { catalog });
  ui.render({ clients: [client("a"), client("b"), client("c"), client("d")] });
  const input = rows(root)[1]?.querySelector("input");
  input?.focus();
  if (input) {
    input.value = "абв";
    input.setSelectionRange(1, 2);
  }
  // b stays in place, a moves around it.
  ui.render({ clients: [client("b"), client("c"), client("d"), client("a")] });
  assertEquals(document.activeElement === input, true, "focus after others moved");
  // b itself has to move.
  ui.render({ clients: [client("c"), client("d"), client("a"), client("b")] });
  assertEquals(document.activeElement === input, true, "focus after its own row moved");
  assertEquals([input?.selectionStart, input?.selectionEnd], [1, 2]);
  assertEquals(aliases(root), ["alias-c", "alias-d", "alias-a", "alias-b"]);
});

test("data-list: a repeated key is an error", (root) => {
  root.append(listMarkup());
  const ui = connect(root, { catalog });
  throwsWith(() => ui.render({ clients: [client("a"), client("a")] }), '"a"');
});

test("data-list: a key that is not a string or a number is an error", (root) => {
  root.append(listMarkup());
  const ui = connect(root, { catalog });
  throwsWith(() => ui.render({ clients: [{ ...client("a"), id: null }] }), "key");
});

test("data-list: the template must be one, keyed, with one element", (root) => {
  const cases = [
    h("ul", { "data-list": "xs" }),
    h("ul", { "data-list": "xs" }, h("template", {}, h("li"))),
    h("ul", { "data-list": "xs" }, h("template", { "data-key": "id" }, h("li"), h("li"))),
    h(
      "ul",
      { "data-list": "xs" },
      h("template", { "data-key": "id" }, h("li")),
      h("template", { "data-key": "id" }, h("li")),
    ),
  ];
  for (const list of cases) {
    root.replaceChildren(list);
    throwsWith(() => connect(root, { catalog }), "data-list");
  }
});

test("data-list: bad attributes inside the template fail at connect", (root) => {
  root.append(
    h(
      "ul",
      { "data-list": "xs" },
      h("template", { "data-key": "id" }, h("li", { "data-field": "a b" })),
    ),
  );
  throwsWith(() => connect(root, { catalog }), "a b");
});

// A choice of one client: a fixed first option, then the list's.
function selectMarkup(attrs: Readonly<Record<string, string>> = {}): HTMLSelectElement {
  const select = h(
    "select",
    { name: "client", "data-list": "clients", ...attrs },
    h("option", { value: "", "data-t": "pick" }),
    h(
      "template",
      { "data-key": "id" },
      h("option", { "data-attr-value": "id", "data-field": "alias" }),
    ),
  );
  if (!(select instanceof HTMLSelectElement)) {
    throw new Error("not a select");
  }
  return select;
}
const options = (select: HTMLSelectElement) =>
  [...select.options].map((o) => [o.value, o.textContent]);

test("data-list: a select keeps its own option first and renders it too", (root) => {
  const select = selectMarkup();
  root.append(select);
  connect(root, { catalog }).render({ clients: [client("a"), client("b")] });
  assertEquals(options(select), [
    ["", "Выберите клиента"],
    ["a", "alias-a"],
    ["b", "alias-b"],
  ]);
  assertEquals(select.value, "", "nobody picked");
});

test("data-list: the option picked in a select stays while the list changes around it", (root) => {
  const select = selectMarkup();
  root.append(select);
  const ui = connect(root, { catalog });
  ui.render({ clients: [client("a"), client("b"), client("c")] });
  select.value = "b";
  ui.render({ clients: [client("a"), client("b"), client("c")] });
  assertEquals(select.value, "b", "the same list");
  ui.render({ clients: [client("c"), client("b"), client("a"), client("d")] });
  assertEquals(select.value, "b", "another order");
  ui.render({ clients: [client("a")] });
  assertEquals(select.value, "", "gone from the list: the first option again");
});

test("data-list: elements beside the template are rendered in the outer view", (root) => {
  const list = listMarkup();
  list.prepend(h("li", {}, h("b", { "data-field": "title" })));
  root.append(list);
  const ui = connect(root, { catalog });
  ui.render({ title: "Все", clients: [client("a")] });
  assertEquals(root.querySelector("b")?.textContent, "Все");
  ui.render({ title: "Никого", clients: [] });
  assertEquals(root.querySelector("b")?.textContent, "Никого");
  assertEquals(rows(root).length, 1, "only the list's own rows go");
});
