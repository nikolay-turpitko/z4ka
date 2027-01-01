// Try-out page for the open question of data-value: after the master changed
// a field, how does the code give it back to the view? А: ui.reset(form).
// В: form.reset() (and a reset button), which bind listens to. Both stay
// until real screens show which one is handier.

import { type Binding, connect, type Fields } from "../bind/bind.ts";

type Entry = { readonly id: number; readonly text: string };
let price = 1500;
let log: readonly Entry[] = [];

const view = () => ({ price: String(price), amount: price, note: "", cash: true, log });
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function record(how: string, f: Fields): void {
  const cash = f["cash"] === undefined ? "картой" : "наличными";
  log = [
    { id: log.length + 1, text: `${how}: ${f["amount"] ?? ""} ₽ ${cash} «${f["note"] ?? ""}»` },
    ...log,
  ];
}

const stage = document.getElementById("stage");
if (stage === null) {
  throw new Error("no #stage");
}
const ui: Binding = connect(stage, {
  catalog: new Map(),
  actions: {
    bump: () => {
      price += 100;
      ui.render(view());
    },
  },
  submits: {
    payA: async (fields, ctx) => {
      await wait(500);
      record("А", fields);
      ui.reset(ctx.element);
      ui.render(view());
      return undefined;
    },
    payV: async (fields, ctx) => {
      await wait(500);
      record("В", fields);
      if (ctx.element instanceof HTMLFormElement) {
        ctx.element.reset();
      }
      ui.render(view());
      return undefined;
    },
  },
});
ui.render(view());
