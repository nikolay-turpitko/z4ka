import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, throwsWith, tick, until } from "../testing/dom.ts";
import { connect, type Fields, type Submit } from "./bind.ts";

const catalog = new Map([
  ["error.amount", "Сумма больше долга"],
  ["confirm.pay", "Записать оплату?"],
]);

function payForm(): HTMLFormElement {
  const form = h(
    "form",
    { "data-submit": "pay" },
    h("input", { name: "amount", required: "" }),
    h("input", { name: "note" }),
    h("button", { name: "via", value: "cash" }),
    h("button", { type: "submit", disabled: "" }),
    h("button", { type: "button" }),
  );
  if (!(form instanceof HTMLFormElement)) {
    throw new Error("not a form");
  }
  return form;
}

function input(form: HTMLFormElement, name: string): HTMLInputElement {
  const el = form.elements.namedItem(name);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`no input ${name}`);
  }
  return el;
}

const buttons = (form: HTMLFormElement) =>
  [...form.querySelectorAll("button")].map((b) => b.disabled);

test("data-submit: browser validation first, then the fields as strings", (root) => {
  const got: Fields[] = [];
  const form = payForm();
  root.append(form);
  connect(root, { catalog, submits: { pay: (fields) => void got.push(fields) } }).render({});
  const via = form.querySelector<HTMLButtonElement>("button[name=via]");

  form.requestSubmit(via);
  assertEquals(got.length, 0, "required field empty");

  input(form, "amount").value = "500";
  form.requestSubmit(via);
  assertEquals(got, [{ amount: "500", note: "", via: "cash" }]);
  assertEquals(form.isConnected && document.contains(form), true, "no navigation");
});

test("data-submit: busy while the handler runs", async (root) => {
  let finish: () => void = () => undefined;
  let calls = 0;
  const pay: Submit = () => {
    calls++;
    return new Promise<undefined>((resolve) => {
      finish = () => resolve(undefined);
    });
  };
  const form = payForm();
  root.append(form);
  connect(root, { catalog, submits: { pay } }).render({});
  input(form, "amount").value = "1";

  form.requestSubmit();
  assertEquals(form.getAttribute("aria-busy"), "true");
  assertEquals(buttons(form), [true, true, false]);
  form.requestSubmit();
  assertEquals(calls, 1, "a second submit while busy is ignored");

  finish();
  await tick();
  assertEquals(form.hasAttribute("aria-busy"), false);
  assertEquals(buttons(form), [false, true, false], "an already disabled button stays disabled");
});

test("data-submit: field errors are catalog keys shown by the form", async (root) => {
  const form = payForm();
  root.append(form);
  connect(root, { catalog, submits: { pay: () => ({ amount: "error.amount" }) } }).render({});
  const amount = input(form, "amount");
  amount.value = "900";
  let shown = 0;
  amount.addEventListener("invalid", () => shown++);

  form.requestSubmit();
  await tick();
  assertEquals(shown, 1, "the form reports the error");
  assertEquals(amount.validationMessage, "Сумма больше долга");
  assertEquals(amount.validity.customError, true);

  amount.value = "90";
  amount.dispatchEvent(new Event("input", { bubbles: true }));
  assertEquals(amount.validity.valid, true, "editing the field clears its error");
});

test("data-submit: an error for an unknown field and a failed handler go to onError", async (root) => {
  const errors: string[] = [];
  const form = payForm();
  root.append(form);
  let mode = "field";
  connect(root, {
    catalog,
    submits: {
      pay: () => (mode === "field" ? { nope: "error.amount" } : Promise.reject(new Error("boom"))),
    },
    onError: (e) => errors.push(e instanceof Error ? e.message : String(e)),
  }).render({});
  input(form, "amount").value = "1";
  form.requestSubmit();
  await tick();
  mode = "reject";
  form.requestSubmit();
  await tick();
  assertEquals(errors.length, 2);
  assertEquals(errors[0]?.includes("nope"), true);
  assertEquals(errors[1], "boom");
  assertEquals(form.hasAttribute("aria-busy"), false);
});

test("data-submit + data-confirm: the handler runs only after yes", async (root) => {
  const got: Fields[] = [];
  const form = payForm();
  form.setAttribute("data-confirm", "confirm.pay");
  root.append(
    h(
      "dialog",
      { "data-confirm-dialog": "" },
      h(
        "form",
        { method: "dialog" },
        h("p", { "data-confirm-text": "" }),
        h("button", { value: "ok" }),
      ),
    ),
    form,
  );
  connect(root, { catalog, submits: { pay: (fields) => void got.push(fields) } }).render({});
  input(form, "amount").value = "5";
  form.requestSubmit();
  assertEquals(root.querySelector("[data-confirm-text]")?.textContent, "Записать оплату?");
  assertEquals(got.length, 0);
  root.querySelector<HTMLButtonElement>("dialog button")?.click();
  await until(() => got.length === 1, "the handler after yes");
});

test("data-submit: only on a form, only a known handler", (root) => {
  root.append(h("div", { "data-submit": "pay" }));
  throwsWith(() => connect(root, { catalog, submits: { pay: () => undefined } }), "data-submit");
  root.replaceChildren(payForm());
  throwsWith(() => connect(root, { catalog, submits: {} }), "pay");
});

test("data-submit: a reset form takes its field errors away", async (root) => {
  const form = payForm();
  root.append(form);
  const ui = connect(root, { catalog, submits: { pay: () => ({ amount: "error.amount" }) } });
  ui.render({});
  const amount = input(form, "amount");
  const fail = async (): Promise<void> => {
    amount.value = "900";
    form.requestSubmit();
    await tick();
    assertEquals(amount.validity.customError, true);
  };
  await fail();
  form.reset();
  assertEquals(amount.validity.customError, false, "form.reset()");
  await fail();
  ui.reset(form);
  assertEquals(amount.validity.customError, false, "ui.reset()");
  amount.setCustomValidity("чужое");
  form.reset();
  assertEquals(amount.validationMessage, "чужое", "an error bind did not set is not its to clear");
});
