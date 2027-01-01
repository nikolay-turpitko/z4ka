import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, throwsWith, tick, until } from "../testing/dom.ts";
import { type ActionContext, connect } from "./bind.ts";

const catalog = new Map([
  ["confirm.delete", "Удалить?"],
  ["confirm.yes", "Да"],
  ["confirm.no", "Нет"],
]);

type Call = { name: string; args: Readonly<Record<string, string>>; key: string | undefined };

function recorder() {
  const calls: Call[] = [];
  const action = (name: string) => (ctx: ActionContext) => {
    calls.push({ name, args: ctx.args, key: ctx.key });
  };
  return { calls, action };
}

function confirmDialog(): HTMLElement {
  return h(
    "dialog",
    { "data-confirm-dialog": "" },
    h(
      "form",
      { method: "dialog" },
      h("p", { "data-confirm-text": "" }),
      h("button", { value: "cancel", "data-t": "confirm.no" }),
      h("button", { value: "ok", "data-t": "confirm.yes" }),
    ),
  );
}

test("data-action: a click calls the action with its static arguments", (root) => {
  const { calls, action } = recorder();
  root.append(h("button", { "data-action": "markPaid", "data-arg-kind": "cash" }, h("span")));
  connect(root, { catalog, actions: { markPaid: action("markPaid") } }).render({});
  root.querySelector("span")?.click();
  assertEquals(calls, [{ name: "markPaid", args: { kind: "cash" }, key: undefined }]);
});

test("data-action: event:name listens to that event; the nearest match wins", (root) => {
  const { calls, action } = recorder();
  root.append(
    h(
      "div",
      { "data-action": "outer" },
      h("select", { "data-action": "change:setFilter" }, h("option", { value: "x" })),
      h("button", { "data-action": "inner" }),
    ),
  );
  connect(root, {
    catalog,
    actions: { outer: action("outer"), inner: action("inner"), setFilter: action("setFilter") },
  }).render({});
  root.querySelector("select")?.dispatchEvent(new Event("change", { bubbles: true }));
  root.querySelector("button")?.click();
  root.querySelector("select")?.click();
  assertEquals(
    calls.map((c) => c.name),
    ["setFilter", "inner", "outer"],
  );
});

test("data-action: inside a list row the row key comes along", (root) => {
  const { calls, action } = recorder();
  root.append(
    h(
      "ul",
      { "data-list": "xs" },
      h("template", { "data-key": "id" }, h("li", {}, h("button", { "data-action": "pick" }))),
    ),
  );
  connect(root, { catalog, actions: { pick: action("pick") } }).render({
    xs: [{ id: "a" }, { id: "b" }],
  });
  root.querySelectorAll("button")[1]?.click();
  assertEquals(calls, [{ name: "pick", args: {}, key: "b" }]);
});

test("data-action: an unknown action is an error at connect", (root) => {
  root.append(h("button", { "data-action": "nope" }));
  throwsWith(() => connect(root, { catalog, actions: {} }), "nope");
  root.replaceChildren(h("button", { "data-action": "go()" }));
  throwsWith(() => connect(root, { catalog, actions: {} }), "go()");
});

test("data-action: a failed async action goes to onError", async (root) => {
  const errors: unknown[] = [];
  root.append(h("button", { "data-action": "boom" }));
  connect(root, {
    catalog,
    actions: { boom: () => Promise.reject(new Error("boom")) },
    onError: (e) => errors.push(e),
  }).render({});
  root.querySelector("button")?.click();
  await tick();
  assertEquals(
    errors.map((e) => (e instanceof Error ? e.message : "")),
    ["boom"],
  );
});

test("data-confirm: the action runs only after yes in the dialog", async (root) => {
  const { calls, action } = recorder();
  root.append(
    confirmDialog(),
    h("button", { "data-action": "del", "data-confirm": "confirm.delete" }),
  );
  connect(root, { catalog, actions: { del: action("del") } }).render({});
  const dialog = root.querySelector("dialog");
  const [no, yes] = [...root.querySelectorAll<HTMLButtonElement>("dialog button")];
  const trigger = root.querySelector<HTMLButtonElement>(":scope > button");

  trigger?.click();
  assertEquals(dialog?.open, true);
  assertEquals(root.querySelector("[data-confirm-text]")?.textContent, "Удалить?");
  no?.click();
  await tick();
  assertEquals([dialog?.open, calls.length], [false, 0]);

  trigger?.click();
  yes?.click();
  await until(() => calls.length === 1, "the action after yes");
  assertEquals(dialog?.open, false);
});

test("data-confirm: a late close event of the last question answers nothing new", async (root) => {
  const { calls, action } = recorder();
  root.append(
    confirmDialog(),
    h("button", { "data-action": "del", "data-confirm": "confirm.delete" }),
  );
  connect(root, { catalog, actions: { del: action("del") } }).render({});
  const [no, yes] = [...root.querySelectorAll<HTMLButtonElement>("dialog button")];
  const trigger = root.querySelector<HTMLButtonElement>(":scope > button");
  // No task runs between the clicks: the close event of "no" arrives later.
  trigger?.click();
  no?.click();
  trigger?.click();
  yes?.click();
  await until(() => calls.length > 0, "the action after yes");
  await tick();
  await tick();
  assertEquals(calls.length, 1);
});

test("data-confirm: a late close event leaves an open question open", async (root) => {
  const { calls, action } = recorder();
  root.append(
    confirmDialog(),
    h("button", { "data-action": "del", "data-confirm": "confirm.delete" }),
  );
  connect(root, { catalog, actions: { del: action("del") } }).render({});
  const dialog = root.querySelector("dialog");
  const [no, yes] = [...root.querySelectorAll<HTMLButtonElement>("dialog button")];
  const trigger = root.querySelector<HTMLButtonElement>(":scope > button");
  trigger?.click();
  const closed = new Promise((resolve) =>
    dialog?.addEventListener("close", resolve, { once: true }),
  );
  no?.click();
  trigger?.click();
  await closed; // the close event of "no", while the second question is open
  await tick();
  assertEquals([dialog?.open, calls.length], [true, 0]);
  yes?.click();
  await until(() => calls.length > 0, "the action after yes");
  assertEquals(calls.length, 1);
});

test("data-confirm: closing without a button is no, even after a yes", async (root) => {
  const { calls, action } = recorder();
  root.append(
    confirmDialog(),
    h("button", { "data-action": "del", "data-confirm": "confirm.delete" }),
  );
  connect(root, { catalog, actions: { del: action("del") } }).render({});
  const dialog = root.querySelector("dialog");
  const yes = root.querySelectorAll<HTMLButtonElement>("dialog button")[1];
  const trigger = root.querySelector<HTMLButtonElement>(":scope > button");
  trigger?.click();
  yes?.click();
  await until(() => calls.length === 1, "the action after yes");
  trigger?.click();
  const closed = new Promise((resolve) =>
    dialog?.addEventListener("close", resolve, { once: true }),
  );
  dialog?.close(); // as Escape does: no returnValue of its own
  await closed;
  await tick();
  assertEquals(calls.length, 1);
});

test("data-confirm: without a confirm dialog in the root, connect fails", (root) => {
  root.append(h("button", { "data-action": "del", "data-confirm": "confirm.delete" }));
  throwsWith(() => connect(root, { catalog, actions: { del: () => undefined } }), "data-confirm");
});
