// The «Оплата» form connected through bind, on the real markup of
// static/index.html with the real catalog, next to the panel it opens from:
// the form for the row's client, the debt and the new lessons, the total, the
// checks of the fields and the one record it writes; then the whole way of
// a client who buys on credit, takes two lessons, pays the debt and gets a
// receipt.
import { connect } from "../bind/bind.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import { block, client, DAY, HOUR, journal, ms, must, T0, uuid } from "../domain/fixture_test.ts";
import { blockId, deviceId, eventId, paymentId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { until } from "../testing/dom.ts";
import { pageElement } from "../testing/page.ts";
import { catalogOf } from "./i18n.ts";
import { panelScreen, resetTools } from "./panel.ts";
import { type PaymentView, paymentScreen } from "./payment.ts";
import { type Serial, serial } from "./serial.ts";
import { sketchSubmits } from "./sketch.ts";
import { type JournalStore, memoryStore } from "./store.ts";

// 2026-12-11 09:00 UTC, 12:00 in Moscow.
const NOW = T0 + 10 * DAY;
const DEVICE = must(deviceId(uuid(8003)));

// Тихий кит: no block. Весёлый дельфин: 5 lessons for 7 500 ₽, none paid,
// two taken — owes two, about 3 000 ₽. Юркая белка: one lesson taken, no
// block. Each has a lesson to mark held now and one an hour ago.
function seed(): readonly JournalEvent[] {
  const j = journal();
  j.client(1, "Тихий кит");
  j.lesson(1, 1, NOW - HOUR);
  j.lesson(2, 1, NOW);
  j.client(2, "Весёлый дельфин");
  j.block(1, 2, 5, T0, { price: 750_000 });
  j.lesson(3, 2, T0 + DAY);
  j.completed(3);
  j.lesson(4, 2, T0 + 2 * DAY);
  j.completed(4);
  j.client(3, "Юркая белка");
  j.lesson(5, 3, T0 + DAY);
  j.completed(5);
  return j.events;
}

// A store that counts its writes: one form, one record.
function counting(store: JournalStore): { readonly store: JournalStore; writes: () => number } {
  let writes = 0;
  return {
    store: {
      append: (events) => {
        writes += 1;
        return store.append(events);
      },
      all: () => store.all(),
      state: () => store.state(),
      head: (device) => store.head(device),
    },
    writes: () => writes,
  };
}

async function mount(root: HTMLElement, store: JournalStore, writes: Serial = serial()) {
  const panelSection = pageElement("panel");
  const formSection = pageElement("payment");
  root.append(panelSection, formSection);
  let events = 0;
  let blocks = 0;
  let payments = 0;
  const log: string[] = [];
  let paymentView: PaymentView | undefined;
  let panelView: Parameters<Parameters<typeof panelScreen>[0]["show"]>[0] | undefined;
  const draw = (): void => {
    if (panelView !== undefined && paymentView !== undefined) {
      ui.render({ panel: panelView, payment: paymentView });
    }
  };
  const envelope = {
    now: () => ms(NOW),
    newEventId: () => {
      events += 1;
      return must(eventId(uuid(50_000 + events)));
    },
    device: DEVICE,
    locale: "ru",
    timeZone: "Europe/Moscow",
  };
  const panel = panelScreen({
    ...envelope,
    store,
    writes,
    onHeld: () => Promise.resolve(),
    onUnmarked: () => undefined,
    resetTools: () => resetTools(root),
    show: (view) => {
      panelView = view;
      draw();
    },
  });
  const payment = paymentScreen({
    ...envelope,
    store,
    writes,
    resetForms: () => {
      for (const form of formSection.querySelectorAll("form")) {
        form.reset();
      }
    },
    newBlockId: () => {
      blocks += 1;
      return must(blockId(uuid(1100 + blocks)));
    },
    newPaymentId: () => {
      payments += 1;
      return must(paymentId(uuid(3100 + payments)));
    },
    openScreen: () => {
      log.push(`open ${text(root, "payment.alias")}`);
    },
    onSaved: async () => {
      log.push("saved");
      await panel.refresh();
    },
    goBack: () => log.push("back"),
    show: (view) => {
      paymentView = view;
      draw();
    },
  });
  paymentView = payment.initial;
  const ui = connect(root, {
    catalog: catalogOf(ru),
    actions: {
      ...panel.actions,
      ...payment.actions,
      openClient: (ctx) => ctx.event.preventDefault(),
      back: () => undefined,
    },
    submits: { ...sketchSubmits, ...payment.submits },
  });
  await panel.refresh();
  return { log: () => log, payment };
}

const ROWS = "[data-list='panel.rows'] > li";

function row(root: HTMLElement, alias: string): HTMLElement {
  for (const li of root.querySelectorAll<HTMLElement>(ROWS)) {
    if (li.querySelector("[data-field=alias]")?.textContent === alias) {
      return li;
    }
  }
  throw new Error(`no row ${alias}`);
}

// A control found by its word (catalog key), not by the attributes under test.
function control(el: ParentNode, key: string): HTMLElement {
  const found = el.querySelector(`[data-t="${key}"]`)?.closest<HTMLElement>("a, button");
  if (found === null || found === undefined) {
    throw new Error(`no control ${key}`);
  }
  return found;
}

function shown(el: Element | null): boolean {
  return el !== null && el.closest("[hidden]") === null;
}

// The text of a data-field of the page.
function text(root: HTMLElement, path: string): string {
  return root.querySelector(`[data-field="${path}"]`)?.textContent ?? "";
}

// The badge of a row: its word and its numbers, as the master reads it.
function badge(root: HTMLElement, alias: string): string {
  const chips = [...row(root, alias).querySelectorAll<HTMLElement>(".chip")].filter(shown);
  return chips
    .map((c) => [...c.querySelectorAll("span")].map((s) => s.textContent).join(" "))
    .join();
}

function field(root: HTMLElement, name: string): HTMLInputElement {
  const el = root.querySelector(`#payment [name="${name}"]`);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`no field ${name}`);
  }
  return el;
}

// The line or block of the form under this word is shown.
function visible(root: HTMLElement, key: string): boolean {
  return shown(root.querySelector(`#payment [data-t="${key}"]`));
}

function type(root: HTMLElement, name: string, value: string): void {
  const el = field(root, name);
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function tick(root: HTMLElement, name: string, on: boolean): void {
  const el = field(root, name);
  if (el.checked !== on) {
    el.click();
  }
}

async function openFor(root: HTMLElement, alias: string, log: () => string[]): Promise<void> {
  const seen = log().length;
  control(row(root, alias), "action.payment").click();
  await until(() => log().length > seen, "the form opens");
}

async function save(root: HTMLElement, log: () => string[]): Promise<void> {
  const seen = log().length;
  control(root.querySelector("#payment > header") ?? root, "payment.save").click();
  await until(() => log().length > seen || errorOf(root) !== "", "saved or refused");
}

function saveButton(root: HTMLElement): HTMLButtonElement {
  const el = control(root.querySelector("#payment > header") ?? root, "payment.save");
  if (!(el instanceof HTMLButtonElement)) {
    throw new Error("«Сохранить» is not a button");
  }
  return el;
}

// The fields the form refuses, with their messages.
function errorOf(root: HTMLElement): string {
  return [...root.querySelectorAll<HTMLInputElement>("#payment input")]
    .filter((el) => el.validationMessage !== "")
    .map((el) => `${el.name}: ${el.validationMessage}`)
    .join("; ");
}

function word(key: string): string {
  const t = catalogOf(ru).get(key);
  if (t === undefined) {
    throw new Error(`no catalog key ${key}`);
  }
  return t;
}

test("payment: «Оплата» in a row opens the form for its client; no debt — new lessons", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Тихий кит", screen.log);
  assertEquals(screen.log(), ["open Тихий кит"], "the client is set before the screen shows");
  assertEquals(visible(root, "payment.debt"), false, "nothing owed: no debt line");
  assertEquals(shown(field(root, "fresh")), false, "one part only: nothing to tick");
  assertEquals(visible(root, "payment.count"), true);
  assertEquals(saveButton(root).disabled, false);
  assertEquals(field(root, "count").value, "5");
  assertEquals(field(root, "price").value, "");
  assertEquals(field(root, "later").checked, false);
  assertEquals(field(root, "receipt").checked, false);
  assertEquals(visible(root, "payment.uncharged"), false, "nothing taken past a block");
  assertEquals(text(root, "payment.total"), "0\u00a0₽");
});

test("payment: a debtor's form ticks the debt, its sum about and its lessons", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Весёлый дельфин", screen.log);
  assertEquals(visible(root, "payment.debt"), true);
  assertEquals(shown(field(root, "fresh")), true, "two parts: each has its tick");
  assertEquals(field(root, "debt").checked, true);
  assertEquals(field(root, "debtAmount").value, "3000");
  assertEquals(field(root, "debtLessons").value, "2");
  assertEquals(field(root, "fresh").checked, false, "new lessons not ticked");
  assertEquals(visible(root, "payment.count"), false, "their fields hidden");
  assertEquals(text(root, "payment.total"), "3\u00a0000\u00a0₽");
});

test("payment: opened for new lessons, a debtor's form offers the debt untouched", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await screen.payment.open(client(2), "fresh");
  assertEquals(screen.log(), ["open Весёлый дельфин"]);
  assertEquals(visible(root, "payment.debt"), true, "the debt is offered");
  assertEquals(field(root, "debt").checked, false, "but not ticked");
  assertEquals(visible(root, "payment.amount"), false);
  assertEquals(field(root, "fresh").checked, true);
  assertEquals(visible(root, "payment.count"), true);
  assertEquals(text(root, "payment.total"), "0\u00a0₽");
  tick(root, "debt", true);
  assertEquals(field(root, "debtAmount").value, "3000", "ticked, the debt has its sum");
});

test("payment: lessons taken past a block — the form says new lessons settle them", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Юркая белка", screen.log);
  assertEquals(visible(root, "payment.debt"), false, "no debt inside a block");
  assertEquals(visible(root, "payment.uncharged"), true);
  assertEquals(text(root, "payment.uncharged"), "1");
});

test("payment: 1, 5 and 10 fill the count; the total follows the ticks and the sums", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Весёлый дельфин", screen.log);
  tick(root, "fresh", true);
  assertEquals(visible(root, "payment.count"), true, "new lessons open");
  control(root.querySelector("#payment") ?? root, "payment.quick.ten").click();
  assertEquals(field(root, "count").value, "10");
  control(root.querySelector("#payment") ?? root, "payment.quick.one").click();
  assertEquals(field(root, "count").value, "1");
  type(root, "price", "2 000");
  assertEquals(text(root, "payment.total"), "5\u00a0000\u00a0₽", "debt and new lessons");
  tick(root, "later", true);
  assertEquals(text(root, "payment.total"), "3\u00a0000\u00a0₽", "paid later: not received");
  type(root, "debtAmount", "2500,50");
  assertEquals(text(root, "payment.total"), "2\u00a0500,50\u00a0₽");
  tick(root, "debt", false);
  assertEquals(visible(root, "payment.amount"), false, "debt fields hidden");
  assertEquals(text(root, "payment.total"), "0\u00a0₽");
});

test("payment: the price of one lesson follows the count and the price of the block", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Тихий кит", screen.log);
  assertEquals(visible(root, "payment.perLesson.about"), false, "no price yet");
  type(root, "price", "7 500");
  assertEquals(visible(root, "payment.perLesson.about"), true);
  assertEquals(text(root, "payment.perLesson"), "1\u00a0500\u00a0₽", "7 500 ₽ for 5 lessons");
  control(root.querySelector("#payment") ?? root, "payment.quick.ten").click();
  assertEquals(text(root, "payment.perLesson"), "750\u00a0₽", "the quick button recounts");
  type(root, "price", "");
  assertEquals(visible(root, "payment.perLesson.about"), false, "no price, no line");
  type(root, "price", "0");
  assertEquals(visible(root, "payment.perLesson.about"), false, "zero is not a price");
  type(root, "price", "7 500");
  tick(root, "later", true);
  assertEquals(text(root, "payment.perLesson"), "750\u00a0₽", "paid later: the same price");
});

test("payment: with neither part ticked there is nothing to save, the button is off", async (root) => {
  const { store, writes } = counting(memoryStore(seed()));
  const screen = await mount(root, store);
  await openFor(root, "Весёлый дельфин", screen.log);
  assertEquals(saveButton(root).disabled, false, "the debt is ticked");
  tick(root, "debt", false);
  assertEquals(saveButton(root).disabled, true, "nothing ticked");
  saveButton(root).click();
  assertEquals(errorOf(root), "", "no refusal to read: the button does not press");
  tick(root, "fresh", true);
  assertEquals(saveButton(root).disabled, false, "new lessons ticked");
  tick(root, "fresh", false);
  await openFor(root, "Тихий кит", screen.log);
  assertEquals(saveButton(root).disabled, false, "a new opening starts afresh");
  assertEquals(writes(), 0, "nothing written");
});

test("payment: the form refuses what it cannot write, at the field", async (root) => {
  const { store, writes } = counting(memoryStore(seed()));
  const screen = await mount(root, store);
  await openFor(root, "Весёлый дельфин", screen.log);
  type(root, "debtAmount", "три тысячи");
  await save(root, screen.log);
  assertEquals(errorOf(root), `debtAmount: ${word("payment.error.money.invalid")}`);
  type(root, "debtAmount", "3000");
  type(root, "debtLessons", "1,5");
  await save(root, screen.log);
  assertEquals(errorOf(root), `debtLessons: ${word("payment.error.lessons")}`);
  type(root, "debtLessons", "2");
  tick(root, "fresh", true);
  type(root, "count", "0");
  await save(root, screen.log);
  assertEquals(
    errorOf(root),
    `count: ${word("payment.error.count")}; price: ${word("payment.error.money.empty")}`,
  );
  type(root, "price", "7500");
  type(root, "count", "1001");
  await save(root, screen.log);
  assertEquals(errorOf(root), `count: ${word("payment.error.count")}`);
  type(root, "count", "5");
  type(root, "price", "7500,555");
  await save(root, screen.log);
  assertEquals(errorOf(root), `price: ${word("payment.error.money.ambiguous")}`);
  type(root, "price", "1000000000");
  await save(root, screen.log);
  assertEquals(errorOf(root), `price: ${word("payment.error.total")}`);
  assertEquals(writes(), 0, "nothing written");
  assertEquals(screen.log(), ["open Весёлый дельфин"], "the form stays");
});

test("payment: the record waits for the page's writes before it", async (root) => {
  const { store, writes } = counting(memoryStore(seed()));
  const queue = serial();
  let release = (): void => undefined;
  const held = queue(() => new Promise<void>((done) => (release = done)));
  const screen = await mount(root, store, queue);
  await openFor(root, "Весёлый дельфин", screen.log);
  control(root.querySelector("#payment > header") ?? root, "payment.save").click();
  for (let i = 0; i < 10; i++) {
    await new Promise((done) => setTimeout(done, 0));
  }
  assertEquals(writes(), 0, "nothing written while another write runs");
  release();
  await held;
  await until(() => screen.log().includes("back"), "saved");
  assertEquals(writes(), 1, "written after it");
});

test("payment: the debt and a new block are one record: the block, then one payment", async (root) => {
  const { store, writes } = counting(memoryStore(seed()));
  const screen = await mount(root, store);
  await openFor(root, "Весёлый дельфин", screen.log);
  tick(root, "fresh", true);
  control(root.querySelector("#payment") ?? root, "payment.quick.ten").click();
  type(root, "price", "14000");
  tick(root, "receipt", true);
  await save(root, screen.log);
  assertEquals(screen.log(), ["open Весёлый дельфин", "saved", "back"]);
  assertEquals(writes(), 1, "one record");
  const [b, p] = (await store.all()).slice(-2);
  assertEquals(b?.type === "block.created" ? b.data : b, {
    id: block(101),
    client_id: client(2),
    purchased: 10,
    price: 1_400_000,
    purchased_on: "2026-12-11",
    expires_on: null,
  });
  assertEquals(p?.type === "payment.recorded" ? p.data : p, {
    id: must(paymentId(uuid(3101))),
    client_id: client(2),
    parts: [
      { block_id: block(1), amount: 300_000, lessons_count: 2 },
      { block_id: block(101), amount: 1_400_000, lessons_count: 10 },
    ],
    paid_at: NOW,
    receipt_status: "issued",
    note: "",
  });
  assertEquals([b?.seq, p?.seq], [1, 2], "the block first: the payment names it");
  for (const e of [b, p]) {
    assertEquals(decodeEvent(e), { ok: true, value: e }, "the codec reads it back");
  }
});

test("payment: a block paid later is a block alone, no payment", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openFor(root, "Тихий кит", screen.log);
  type(root, "price", "7500");
  tick(root, "later", true);
  await save(root, screen.log);
  const last = (await store.all()).slice(-2);
  assertEquals(
    last.map((e) => e.type),
    ["lesson.completed", "block.created"],
    "nothing after the block",
  );
});

test("payment: the form opens from outside with the client given", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await screen.payment.open(client(2));
  assertEquals(screen.log(), ["open Весёлый дельфин"]);
  assertEquals(field(root, "debt").checked, true);
});

test("payment: a new opening starts afresh, for the other client", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Весёлый дельфин", screen.log);
  tick(root, "fresh", true);
  type(root, "price", "9000");
  tick(root, "later", true);
  await openFor(root, "Тихий кит", screen.log);
  assertEquals(field(root, "fresh").checked, true);
  assertEquals(field(root, "price").value, "", "the price typed for another is gone");
  assertEquals(field(root, "later").checked, false);
  assertEquals(text(root, "payment.alias"), "Тихий кит");
});

// The way of 064: sell 5 lessons on credit, take two, pay the debt, mark the
// receipt; the rest, the debt and the receipts on the panel agree at each step.
test("payment: five on credit, two taken, the debt paid, the receipt marked", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  const checks = () => root.querySelector('[data-t="panel.checks.title"]')?.closest("details");
  assertEquals(shown(checks() ?? null), false, "no payment waits for a receipt");

  await openFor(root, "Тихий кит", screen.log);
  control(root.querySelector("#payment") ?? root, "payment.quick.five").click();
  type(root, "price", "7500");
  tick(root, "later", true);
  await save(root, screen.log);
  await until(() => badge(root, "Тихий кит") === "проведено 0 из 5", "five of five");
  assertEquals(shown(control(row(root, "Тихий кит"), "action.payment")), true, "not paid whole");
  assertEquals(shown(checks() ?? null), false, "no payment yet");

  control(row(root, "Тихий кит"), "action.held").click();
  await until(() => badge(root, "Тихий кит") === "долг 1", "one owed");
  control(row(root, "Тихий кит"), "action.held").click();
  await until(() => badge(root, "Тихий кит") === "долг 2", "two owed");

  await openFor(root, "Тихий кит", screen.log);
  assertEquals(field(root, "debt").checked, true);
  assertEquals(field(root, "debtAmount").value, "3000", "two of 7 500 ₽ for five");
  assertEquals(field(root, "debtLessons").value, "2");
  assertEquals(field(root, "fresh").checked, false);
  await save(root, screen.log);
  await until(() => badge(root, "Тихий кит") === "проведено 2 из 5", "paid, three left");
  assertEquals(shown(control(row(root, "Тихий кит"), "action.payment")), true, "not paid whole");
  assertEquals(shown(checks() ?? null), true, "the payment waits for its receipt");
  assertEquals(text(root, "panel.checks.count"), "1");
  const line = checks()?.querySelector("li");
  assertEquals(
    [...(line?.querySelectorAll("[data-field]") ?? [])].map((el) => el.textContent),
    ["Тихий кит", "11.12, 12:00", "3\u00a0000\u00a0₽"],
  );

  control(line ?? root, "action.check").click();
  await until(() => !shown(checks() ?? null), "no payment waits for a receipt");
  assertEquals(badge(root, "Тихий кит"), "проведено 2 из 5");
  const kinds = (await store.all()).slice(-5).map((e) => e.type);
  assertEquals(kinds, [
    "block.created",
    "lesson.completed",
    "lesson.completed",
    "payment.recorded",
    "payment.changed",
  ]);
});

// A block sold to be paid later is paid before any lesson: from the card, the
// form offers that block's lessons in the debt line.
test("payment: a block paid later and not yet taken is paid in the debt line", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openFor(root, "Тихий кит", screen.log);
  type(root, "price", "7500");
  tick(root, "later", true);
  await save(root, screen.log);
  await until(() => badge(root, "Тихий кит") === "проведено 0 из 5", "five of five");

  await screen.payment.open(client(1));
  assertEquals(visible(root, "payment.debt"), true, "the unpaid block is offered");
  assertEquals(field(root, "debt").checked, true);
  assertEquals(field(root, "debtAmount").value, "7500");
  assertEquals(field(root, "debtLessons").value, "5");
  assertEquals(field(root, "fresh").checked, false);
  assertEquals(text(root, "payment.total"), "7\u00a0500\u00a0₽");
  await save(root, screen.log);
  const p = (await store.all()).at(-1);
  assertEquals(p?.type === "payment.recorded" ? p.data.parts : p, [
    { block_id: block(101), amount: 750_000, lessons_count: 5 },
  ]);
  assertEquals(badge(root, "Тихий кит"), "проведено 0 из 5");
});

test("payment: a part of the debt leaves the rest owed", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openFor(root, "Весёлый дельфин", screen.log);
  type(root, "debtAmount", "1500");
  type(root, "debtLessons", "1");
  await save(root, screen.log);
  await until(() => badge(root, "Весёлый дельфин") === "долг 1", "one still owed");
  assertEquals(shown(control(row(root, "Весёлый дельфин"), "action.payment")), true);
  await openFor(root, "Весёлый дельфин", screen.log);
  assertEquals(field(root, "debtAmount").value, "1500");
  assertEquals(field(root, "debtLessons").value, "1");
});

test("payment: a new block takes the lessons taken past a block first", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openFor(root, "Юркая белка", screen.log);
  type(root, "price", "7500");
  await save(root, screen.log);
  await until(() => badge(root, "Юркая белка") === "проведено 1 из 5", "the taken one charged");
  assertEquals(shown(control(row(root, "Юркая белка"), "action.payment")), false, "in order");
});

test("payment: nothing received waits for no receipt", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openFor(root, "Тихий кит", screen.log);
  control(root.querySelector("#payment") ?? root, "payment.quick.one").click();
  type(root, "price", "0");
  await save(root, screen.log);
  const p = (await store.all()).at(-1);
  assertEquals(p?.type === "payment.recorded" ? p.data.receipt_status : p, "none");
});

test("payment: the price of one lesson reads «≈ … ₽ за занятие»", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Тихий кит", screen.log);
  type(root, "price", "7 500");
  const line = root.querySelector('#payment [data-field="payment.perLesson"]')?.closest("p");
  assertEquals(line?.textContent?.replace(/\s+/g, " "), "≈ 1 500 ₽ за занятие");
});

test("payment: a quick count button keeps the debt in the total", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openFor(root, "Весёлый дельфин", screen.log);
  tick(root, "fresh", true);
  assertEquals(text(root, "payment.total"), "3\u00a0000\u00a0₽", "the debt is ticked");
  control(root.querySelector("#payment") ?? root, "payment.quick.ten").click();
  assertEquals(text(root, "payment.total"), "3\u00a0000\u00a0₽", "the button keeps the debt");
});
