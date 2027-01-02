// The clients panel connected through bind: rows from the journal, the
// «Состоялось» action and the filter, on the real panel markup of
// static/index.html with the real catalog and the page's actions.
import { connect } from "../bind/bind.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import {
  client,
  DAY,
  HOUR,
  journal,
  lesson,
  MINUTE,
  ms,
  must,
  payment,
  T0,
  uuid,
} from "../domain/fixture_test.ts";
import { clientId, deviceId, eventId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { tick, until } from "../testing/dom.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import { catalogOf } from "./i18n.ts";
import { panelScreen, resetTools } from "./panel.ts";
import { serial } from "./serial.ts";
import { sketchSubmits } from "./sketch.ts";
import { type JournalStore, memoryStore } from "./store.ts";

const NOW = T0 + 10 * DAY;
const DEVICE = must(deviceId(uuid(8003)));

// Мощный лев: 5 lessons bought and paid, 2 attended, one lesson now.
// Грациозная лань: 4 lessons bought, 1 paid, 2 attended ten days ago — owes
// one, overdue. Быстрая лиса: 4 bought, none paid, 1 attended yesterday —
// owes one, not yet overdue. Тихий кит: no block.
//
// more: clients added after them without a block: they stand last and owe
// nothing. Seven make eleven clients, enough for the search and the filter.
const MORE = ["Аист", "Бобр", "Волк", "Гусь", "Дрозд", "Енот", "Журавль"];
function seed(more = 0): readonly JournalEvent[] {
  const j = journal();
  j.client(1, "Мощный лев");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 5);
  j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  j.lesson(2, 1, T0 + 2 * DAY);
  j.completed(2);
  j.lesson(3, 1, NOW + 10 * MINUTE);
  j.client(2, "Грациозная лань");
  j.block(2, 2, 4, T0);
  j.paid(2, 2, 2, 1);
  j.lesson(4, 2, T0 + DAY);
  j.completed(4);
  j.lesson(5, 2, T0 + 2 * DAY);
  j.completed(5);
  j.client(3, "Быстрая лиса");
  j.block(3, 3, 4, T0);
  j.lesson(6, 3, NOW - DAY);
  j.completed(6, { at: NOW - DAY });
  j.client(4, "Тихий кит");
  MORE.slice(0, more).forEach((alias, i) => {
    j.client(5 + i, alias);
  });
  return j.events;
}

// The clients whose «Оплата» was tapped, by the row's key; mount clears it.
const paymentOpened: (string | undefined)[] = [];
// How many times the panel said a mark was taken off; mount clears it.
let unmarked = 0;

async function mount(
  root: HTMLElement,
  store: JournalStore,
  onHeld: () => Promise<void> = () => Promise.resolve(),
) {
  paymentOpened.length = 0;
  unmarked = 0;
  root.append(pageElement("panel"));
  let n = 0;
  const panel = panelScreen({
    store,
    writes: serial(),
    now: () => ms(NOW),
    newEventId: () => {
      n += 1;
      const id = eventId(uuid(50_000 + n));
      if (!id.ok) {
        throw new Error("test id");
      }
      return id.value;
    },
    device: DEVICE,
    locale: "ru",
    timeZone: "UTC",
    onHeld,
    onUnmarked: () => {
      unmarked += 1;
    },
    resetTools: () => resetTools(root),
    show: (view) => ui.render({ panel: view }),
  });
  const ui = connect(root, {
    catalog: catalogOf(ru),
    actions: {
      ...panel.actions,
      openPayment: (ctx) => {
        paymentOpened.push(ctx.key);
      },
      openClient: (ctx) => {
        ctx.event.preventDefault();
      },
    },
    submits: sketchSubmits,
  });
  await panel.refresh();
  return panel;
}

const ROWS = "[data-list='panel.rows'] > li";

function aliases(root: HTMLElement): string[] {
  return [...root.querySelectorAll(`${ROWS} [data-field=alias]`)].map((b) => b.textContent ?? "");
}

function row(root: HTMLElement, alias: string): HTMLElement {
  for (const li of root.querySelectorAll<HTMLElement>(ROWS)) {
    if (li.querySelector("[data-field=alias]")?.textContent === alias) {
      return li;
    }
  }
  throw new Error(`no row ${alias}`);
}

// Markup elements are found by their words (catalog keys), not by the
// attributes under test: a swapped data-show must fail the test.
function action(li: HTMLElement, key: string): HTMLElement | null {
  return li.querySelector(`[data-t="${key}"]`)?.closest<HTMLElement>("a, button") ?? null;
}

// The chip of a row with this word and colour class: a shown one if there
// is one (two chips may share a word and a colour), else the first.
function chip(li: HTMLElement, key: string, colour: string): HTMLElement | null {
  let first: HTMLElement | null = null;
  for (const t of li.querySelectorAll(`[data-t="${key}"]`)) {
    const c = t.closest<HTMLElement>(".chip");
    if (c?.classList.contains(colour)) {
      if (shown(c)) {
        return c;
      }
      first ??= c;
    }
  }
  return first;
}

function shown(el: Element | null): boolean {
  return el !== null && !el.closest("[hidden]");
}

function note(root: HTMLElement, key: string): boolean {
  return shown(root.querySelector(`p[data-t="${key}"]`));
}

test("panel: rows come from the journal, most urgent first, with their actions", async (root) => {
  await mount(root, memoryStore(seed()));
  assertEquals(aliases(root), ["Грациозная лань", "Быстрая лиса", "Мощный лев", "Тихий кит"]);
  const lan = row(root, "Грациозная лань");
  assertEquals(shown(chip(lan, "panel.badge.debt", "error")), true, "red debt badge");
  assertEquals(shown(chip(lan, "panel.badge.debt", "warning")), false, "no yellow debt badge");
  assertEquals(
    chip(lan, "panel.badge.debt", "error")?.querySelector("[data-field]")?.textContent,
    "1",
  );
  assertEquals(shown(action(lan, "action.payment")), true, "payment action");
  assertEquals(action(lan, "action.newBlock"), null, "one money action in a row: «Оплата»");
  assertEquals(shown(action(lan, "action.held")), false, "no lesson to mark");
  const lisa = row(root, "Быстрая лиса");
  assertEquals(shown(chip(lisa, "panel.badge.debt", "warning")), true, "yellow debt badge");
  assertEquals(shown(chip(lisa, "panel.badge.debt", "error")), false, "no red debt badge");
  assertEquals(shown(action(lisa, "action.payment")), true, "payment action");
  const lev = row(root, "Мощный лев");
  const ok = chip(lev, "panel.badge.of", "ok");
  assertEquals(shown(ok), true, "ok badge");
  assertEquals(ok?.querySelector("[data-field=attended]")?.textContent, "2");
  assertEquals(ok?.querySelector("[data-field=purchased]")?.textContent, "5");
  assertEquals(lev.querySelector("[data-field=next]")?.textContent, "пт 09:10");
  assertEquals(shown(action(lev, "action.held")), true, "the lesson now can be marked");
  assertEquals(shown(action(lev, "action.payment")), false, "paid, enough lessons left");
  const kit = row(root, "Тихий кит");
  assertEquals(shown(action(kit, "action.payment")), true, "no block: new lessons to sell");
  assertEquals(shown(kit.querySelector('[data-t="panel.row.noNext"]')), true, "says so");
  assertEquals(shown(lev.querySelector('[data-t="panel.row.noNext"]')), false);
  assertEquals(note(root, "panel.empty"), false, "list not empty");
  assertEquals(note(root, "panel.emptyFilter"), false, "filter not empty");
});

test("panel: «Состоялось» writes lesson.completed and the row shows one lesson less", async (root) => {
  const store = memoryStore(seed());
  await mount(root, store);
  action(row(root, "Мощный лев"), "action.held")?.click();
  const low = () => chip(row(root, "Мощный лев"), "panel.badge.low", "warning");
  await until(
    () => shown(low()) && low()?.querySelector("[data-field]")?.textContent === "2",
    "two lessons left",
  );
  const lev = row(root, "Мощный лев");
  assertEquals(shown(chip(lev, "panel.badge.of", "ok")), false, "ok badge gone");
  assertEquals(shown(action(lev, "action.held")), false, "nothing left to mark");
  assertEquals(shown(lev.querySelector("[data-field=next]")), false, "no next lesson");
  const last = (await store.all()).at(-1);
  assertEquals(
    last === undefined
      ? null
      : { type: last.type, data: last.data, dev: last.dev, seq: last.seq, at: last.at },
    {
      type: "lesson.completed",
      data: { lesson_id: lesson(3), occurred_at: NOW },
      dev: DEVICE,
      seq: 1,
      at: NOW * 1024,
    },
  );
  assertEquals(decodeEvent(last), { ok: true, value: last }, "the codec reads it back");
});

// Each write reads the journal and numbers its event from it: two taps in a
// row must not both take the same number, or the second is refused.
test("panel: two quick «Состоялось» in two rows are both written", async (root) => {
  const j = journal();
  j.client(1, "Мощный лев");
  j.block(1, 1, 5, T0);
  j.lesson(1, 1, NOW - MINUTE);
  j.client(2, "Быстрая лиса");
  j.block(2, 2, 5, T0);
  j.lesson(2, 2, NOW - MINUTE);
  const store = memoryStore(j.events);
  await mount(root, store);
  const lev = action(row(root, "Мощный лев"), "action.held");
  const lisa = action(row(root, "Быстрая лиса"), "action.held");
  lev?.click();
  lisa?.click();
  const marks = async () =>
    (await store.all()).filter((e) => e.type === "lesson.completed").map((e) => e.seq);
  for (let i = 0; i < 20 && (await marks()).length < 2; i++) {
    await tick();
  }
  assertEquals(await marks(), [1, 2]);
});

test("panel: onHeld is called once, after the mark is written", async (root) => {
  const store = memoryStore(seed(7));
  const seen: (string | undefined)[] = [];
  const panel = await mount(root, store, async () => {
    seen.push((await store.all()).at(-1)?.type);
  });
  await setFilter(panel, root, "due");
  search(root, "лев");
  await until(() => aliases(root).length === 0, "nobody");
  await setFilter(panel, root, "all");
  assertEquals(aliases(root), ["Мощный лев"]);
  assertEquals(seen, [], "the filter and the search mark nothing");
  const held = action(row(root, "Мощный лев"), "action.held");
  held?.click();
  await until(() => seen.length > 0, "onHeld");
  assertEquals(seen, ["lesson.completed"]);
  // The old button once more: nothing is left to mark.
  held?.click();
  await tick();
  await tick();
  assertEquals(seen, ["lesson.completed"]);
});

test("panel: the filter keeps the debtors, then all again", async (root) => {
  await mount(root, memoryStore(seed(7)));
  const pick = (value: string) => {
    const radio = root.querySelector<HTMLInputElement>(`input[value=${value}]`);
    if (radio === null) {
      throw new Error(value);
    }
    radio.checked = true;
    radio.dispatchEvent(new Event("change", { bubbles: true }));
  };
  pick("debt");
  await until(() => aliases(root).length === 2, "only the debtors");
  assertEquals(aliases(root), ["Грациозная лань", "Быстрая лиса"]);
  pick("all");
  await until(() => aliases(root).length === 11, "every row");
});

test("panel: an empty filter result has its own note", async (root) => {
  const j = journal();
  for (let i = 1; i <= 11; i++) {
    j.client(i, `Лев ${i}`);
  }
  await mount(root, memoryStore(j.events));
  assertEquals(note(root, "panel.emptyFilter"), false, "eleven rows");
  const radio = root.querySelector<HTMLInputElement>("input[value=due]");
  radio?.dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => aliases(root).length === 0, "no rows");
  assertEquals(note(root, "panel.emptyFilter"), true, "empty filter note");
  assertEquals(note(root, "panel.empty"), false, "no «no clients» note");
});

test("panel: no clients at all has the «no clients» note", async (root) => {
  await mount(root, memoryStore([]));
  assertEquals(aliases(root), []);
  assertEquals(note(root, "panel.empty"), true, "no clients note");
  assertEquals(note(root, "panel.emptyFilter"), false, "no filter note");
});

// Lessons past the blocks: only a new block settles them. Сонный ёж: a block
// of 2 paid, 3 attended yesterday. Бобр: a block of 2 unpaid, 3 attended
// yesterday: owes two to pay and one to a new block. Сова: as Бобр, with a
// lesson now. Each owes recently, and every one is red. Ворона: a block of 2
// unpaid, 1 attended yesterday, a lesson now: owes inside the block only.
function pastBlocks(): readonly JournalEvent[] {
  const j = journal();
  let n = 0;
  const attended = (c: number, times: number) => {
    for (let i = 0; i < times; i++) {
      n += 1;
      j.lesson(n, c, NOW - DAY);
      j.completed(n, { at: NOW - DAY });
    }
  };
  j.client(1, "Сонный ёж");
  j.block(1, 1, 2, T0);
  j.paid(1, 1, 1, 2);
  attended(1, 3);
  j.client(2, "Бобр");
  j.block(2, 2, 2, T0);
  attended(2, 3);
  j.client(3, "Сова");
  j.block(3, 3, 2, T0);
  attended(3, 3);
  j.lesson(100, 3, NOW + 10 * MINUTE);
  j.client(4, "Ворона");
  j.block(4, 4, 2, T0);
  attended(4, 1);
  j.lesson(101, 4, NOW + 10 * MINUTE);
  return j.events;
}

test("panel: lessons past the blocks are red debt with «Оплата» for a new block", async (root) => {
  await mount(root, memoryStore(pastBlocks()));
  const ez = row(root, "Сонный ёж");
  assertEquals(shown(chip(ez, "panel.badge.debt", "error")), true, "red debt badge");
  assertEquals(shown(chip(ez, "panel.badge.debt", "warning")), false, "no yellow debt badge");
  assertEquals(shown(chip(ez, "panel.badge.ended", "error")), false, "no ended badge");
  assertEquals(
    chip(ez, "panel.badge.debt", "error")?.querySelector("[data-field]")?.textContent,
    "1",
  );
  assertEquals(shown(action(ez, "action.payment")), true, "new lessons to sell");
  const bobr = row(root, "Бобр");
  assertEquals(shown(chip(bobr, "panel.badge.debt", "error")), true, "red debt badge");
  assertEquals(
    chip(bobr, "panel.badge.debt", "error")?.querySelector("[data-field]")?.textContent,
    "3",
  );
  assertEquals(shown(action(bobr, "action.payment")), true, "the block's lessons to pay");
  const sova = row(root, "Сова");
  assertEquals(shown(action(sova, "action.held")), true, "the lesson now can be marked");
  assertEquals(shown(action(sova, "action.payment")), true, "new lessons to sell");
  const vorona = row(root, "Ворона");
  assertEquals(shown(chip(vorona, "panel.badge.debt", "warning")), true, "yellow debt badge");
  assertEquals(shown(action(vorona, "action.held")), true, "the lesson now can be marked");
  assertEquals(shown(action(vorona, "action.payment")), true, "the block's lessons to pay");
});

test("panel: the filter menu closes once a filter is picked", async (root) => {
  await mount(root, memoryStore(seed(7)));
  const menu = root.querySelector<HTMLDetailsElement>("details.filter");
  if (menu === null) {
    throw new Error("no filter menu");
  }
  menu.open = true;
  const debt = root.querySelector<HTMLInputElement>("input[value=debt]");
  if (debt === null) {
    throw new Error("no debt filter");
  }
  debt.click();
  await until(() => aliases(root).length === 2, "only the debtors");
  assertEquals(menu.open, false);
  menu.open = true;
  root.querySelector<HTMLInputElement>("input[value=all]")?.click();
  await until(() => aliases(root).length === 11, "every row");
  assertEquals(menu.open, false);
});

// The action called as bind calls it, for elements bind would not reach.
async function setFilter(
  panel: Awaited<ReturnType<typeof mount>>,
  element: Element,
  filter: string,
): Promise<void> {
  const action = panel.actions["setFilter"];
  if (action === undefined) {
    throw new Error("no setFilter");
  }
  await action({ args: { filter }, key: undefined, event: new Event("change"), element });
}

test("panel: a filter set from outside any menu applies", async (root) => {
  const panel = await mount(root, memoryStore(seed(7)));
  await setFilter(panel, root, "debt");
  assertEquals(aliases(root), ["Грациозная лань", "Быстрая лиса"]);
});

test("panel: an unknown filter throws and leaves the menu open", async (root) => {
  const panel = await mount(root, memoryStore(seed(7)));
  const menu = root.querySelector<HTMLDetailsElement>("details.filter");
  const debt = root.querySelector<HTMLInputElement>("input[value=debt]");
  if (menu === null || debt === null) {
    throw new Error("no filter menu");
  }
  menu.open = true;
  let thrown = false;
  try {
    await setFilter(panel, debt, "nobody");
  } catch {
    thrown = true;
  }
  assertEquals(thrown, true, "unknown filter throws");
  assertEquals(menu.open, true, "menu stays open");
  assertEquals(aliases(root).length, 11, "filter unchanged");
});

// A master's typing: the field takes the value, then the input event bubbles.
function search(root: HTMLElement, value: string): void {
  const field = root.querySelector<HTMLInputElement>("input[name=query]");
  if (field === null) {
    throw new Error("no search field");
  }
  field.value = value;
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

test("panel: the search keeps the rows whose alias matches, then all again", async (root) => {
  await mount(root, memoryStore(seed(7)));
  search(root, "ЛА");
  await until(() => aliases(root).length === 1, "only the doe");
  assertEquals(aliases(root), ["Грациозная лань"]);
  search(root, "");
  await until(() => aliases(root).length === 11, "every row again");
});

test("panel: the search narrows the filter, and nobody found has the filter note", async (root) => {
  await mount(root, memoryStore(seed(7)));
  const debt = root.querySelector<HTMLInputElement>("input[value=debt]");
  if (debt === null) {
    throw new Error("no debt filter");
  }
  debt.checked = true;
  debt.dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => aliases(root).length === 2, "only the debtors");
  search(root, "лиса");
  await until(() => aliases(root).length === 1, "only the fox");
  assertEquals(aliases(root), ["Быстрая лиса"]);
  search(root, "лев");
  await until(() => aliases(root).length === 0, "nobody");
  assertEquals(note(root, "panel.emptyFilter"), true, "empty filter note");
  assertEquals(note(root, "panel.empty"), false, "no «no clients» note");
});

test("panel: the search still narrows the list after the filter changes", async (root) => {
  await mount(root, memoryStore(seed(7)));
  search(root, "ы");
  await until(() => aliases(root).length === 2, "the fox and the lion");
  assertEquals(aliases(root), ["Быстрая лиса", "Мощный лев"]);
  const pick = (value: string) =>
    root.querySelector<HTMLInputElement>(`input[value=${value}]`)?.click();
  pick("debt");
  await until(() => aliases(root).length === 1, "only the fox");
  assertEquals(aliases(root), ["Быстрая лиса"]);
  pick("all");
  await until(() => aliases(root).length === 2, "the fox and the lion again");
  assertEquals(aliases(root), ["Быстрая лиса", "Мощный лев"]);
});

test("panel: each row action is an icon of its own, its word for the screen reader only", (root) => {
  const template = pageElement("panel").querySelector("[data-list='panel.rows'] > template");
  if (!(template instanceof HTMLTemplateElement)) {
    throw new Error("no row template");
  }
  root.append(template.content.cloneNode(true));
  const actions = [...root.querySelectorAll(".row-action")].map((el) => ({
    icon: el.querySelector("use")?.getAttribute("href"),
    name: el.querySelector(".visually-hidden")?.getAttribute("data-t"),
    shown: [...el.querySelectorAll("[data-t]:not(.visually-hidden)")].length,
  }));
  assertEquals(actions, [
    { icon: "#i-calendar-check", name: "action.held", shown: 0 },
    { icon: "#i-calendar-check", name: "action.unhold", shown: 0 },
    { icon: "#i-coin", name: "action.payment", shown: 0 },
  ]);
});

// The search and the filter, found by their fields.
function tools(root: HTMLElement): {
  readonly query: HTMLInputElement;
  readonly menu: HTMLDetailsElement;
  readonly filter: () => string | undefined;
} {
  const query = root.querySelector("input[name=query]");
  const menu = root.querySelector("details.filter");
  if (!(query instanceof HTMLInputElement) || !(menu instanceof HTMLDetailsElement)) {
    throw new Error("no search or no filter");
  }
  return {
    query,
    menu,
    filter: () => root.querySelector<HTMLInputElement>("input[name=filter]:checked")?.value,
  };
}

test("panel: the search and the filter show from the eleventh client on", async (root) => {
  await mount(root, memoryStore(seed(6)));
  const { query, menu } = tools(root);
  assertEquals([shown(query), shown(menu)], [false, false], "ten clients");
  root.replaceChildren();
  await mount(root, memoryStore(seed(7)));
  assertEquals([shown(tools(root).query), shown(tools(root).menu)], [true, true], "eleven");
});

test("panel: back at ten clients the query and the filter are gone, on the screen too", async (root) => {
  const events = seed(7);
  const store = memoryStore(events);
  const panel = await mount(root, store);
  const { query, menu, filter } = tools(root);
  root.querySelector<HTMLInputElement>("input[value=debt]")?.click();
  search(root, "лиса");
  await until(() => aliases(root).length === 1, "the fox");
  assertEquals(shown(query), true, "a short list of eleven clients keeps the search");
  menu.open = true;

  const added = events.at(-1);
  if (added === undefined) {
    throw new Error("no events");
  }
  const { id, dev, seq, at, actor, src } = added;
  await store.append([
    {
      ...{ id: must(eventId(uuid(60_001))), dev, seq: seq + 1, at, actor, src },
      type: "event.voided",
      data: { event_id: id, reason: "mistake" },
    },
  ]);
  await panel.refresh();
  assertEquals(shown(query), false, "ten clients");
  assertEquals(aliases(root).length, 10, "the whole list");
  assertEquals([query.value, filter(), menu.open], ["", "all", false]);

  await store.append([
    {
      ...{ id: must(eventId(uuid(60_002))), dev, seq: seq + 2, at, actor, src },
      type: "client.created",
      data: { id: must(clientId(uuid(500))), alias: "Ибис", notes: "" },
    },
  ]);
  await panel.refresh();
  assertEquals(shown(query), true, "eleven again");
  assertEquals(aliases(root).length, 11, "and nothing narrows them");
});

test("panel: «Оплата» in a row opens the payment form for the row's client", async (root) => {
  await mount(root, memoryStore(seed()));
  action(row(root, "Тихий кит"), "action.payment")?.click();
  assertEquals(paymentOpened, [client(4)]);
});

// The payments that wait for a receipt: Мощный лев paid twice, two days apart,
// Грациозная лань once in between; a payment with a receipt and one the
// master tracks no receipt for stay out.
function receipts(): readonly JournalEvent[] {
  const j = journal();
  j.client(1, "Мощный лев");
  j.block(1, 1, 5, T0);
  j.client(2, "Грациозная лань");
  j.block(2, 2, 5, T0);
  j.paid(1, 1, 1, 2, { amount: 300_000, receipt: "pending", paidAt: NOW - HOUR });
  j.paid(2, 1, 1, 1, { amount: 150_000, receipt: "pending", paidAt: T0 + DAY });
  j.paid(3, 2, 2, 3, { amount: 450_000, receipt: "pending", paidAt: T0 + 2 * DAY });
  j.paid(4, 2, 2, 1, { amount: 150_000, receipt: "issued", paidAt: NOW });
  j.paid(5, 1, 1, 1, { amount: 150_000, receipt: "none", paidAt: NOW });
  return j.events;
}

// The receipts line above the list, found by its word.
function checksLine(root: HTMLElement): HTMLDetailsElement {
  const el = root.querySelector('[data-t="panel.checks.title"]')?.closest("details");
  if (!(el instanceof HTMLDetailsElement)) {
    throw new Error("no receipts line");
  }
  return el;
}

// Each payment without a receipt: [alias, when paid, sum].
function checkRows(root: HTMLElement): string[][] {
  return [...checksLine(root).querySelectorAll("li")].map((li) =>
    [...li.querySelectorAll("[data-field]")].map((el) => el.textContent ?? ""),
  );
}

// A store that counts its writes: one tap, one record.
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

test("panel: no payment waits for a receipt, no receipts line", async (root) => {
  await mount(root, memoryStore(seed()));
  assertEquals(shown(checksLine(root)), false);
});

test("panel: the receipts line stands above the list, every day's payments, oldest first", async (root) => {
  await mount(root, memoryStore(receipts()));
  const line = checksLine(root);
  assertEquals(shown(line), true);
  const list = root.querySelector("[data-list='panel.rows']");
  assertEquals(
    list !== null && (line.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
    true,
    "above the list",
  );
  assertEquals(line.open, false, "closed until tapped");
  assertEquals(line.querySelector("summary [data-field]")?.textContent, "3", "how many");
  assertEquals(checkRows(root), [
    ["Мощный лев", "02.12, 09:00", "1\u00a0500\u00a0₽"],
    ["Грациозная лань", "03.12, 09:00", "4\u00a0500\u00a0₽"],
    ["Мощный лев", "11.12, 08:00", "3\u00a0000\u00a0₽"],
  ]);
});

test("panel: «Чек есть» writes payment.changed and the payment leaves the line", async (root) => {
  const store = memoryStore(receipts());
  await mount(root, store);
  const lan = [...checksLine(root).querySelectorAll("li")][1];
  action(lan ?? root, "action.check")?.click();
  await until(() => checkRows(root).length === 2, "two left");
  assertEquals(checksLine(root).querySelector("summary [data-field]")?.textContent, "2");
  const last = (await store.all()).at(-1);
  assertEquals(last === undefined ? null : { type: last.type, data: last.data, seq: last.seq }, {
    type: "payment.changed",
    data: { payment_id: payment(3), receipt_status: "issued" },
    seq: 1,
  });
  assertEquals(decodeEvent(last), { ok: true, value: last }, "the codec reads it back");
});

test("panel: two quick «Чек есть» are both written", async (root) => {
  const store = memoryStore(receipts());
  await mount(root, store);
  const [first, second] = [...checksLine(root).querySelectorAll("li")];
  action(first ?? root, "action.check")?.click();
  action(second ?? root, "action.check")?.click();
  const marks = async () =>
    (await store.all()).filter((e) => e.type === "payment.changed").map((e) => e.seq);
  for (let i = 0; i < 20 && (await marks()).length < 2; i++) {
    await tick();
  }
  assertEquals(await marks(), [1, 2]);
});

test("panel: «Отметить все» marks every payment in one record and the line goes", async (root) => {
  const { store, writes } = counting(memoryStore(receipts()));
  await mount(root, store);
  const all = checksLine(root).querySelector('[data-action="markAllReceipts"]');
  if (!(all instanceof HTMLButtonElement)) {
    throw new Error("no «Отметить все»");
  }
  all.click();
  await until(() => !shown(checksLine(root)), "the line gone");
  assertEquals(writes(), 1, "one record");
  const changed = (await store.all())
    .filter((e) => e.type === "payment.changed")
    .map((e) =>
      e.type === "payment.changed" ? [e.data.payment_id, e.data.receipt_status, e.seq] : [],
    );
  assertEquals(changed, [
    [payment(2), "issued", 1],
    [payment(3), "issued", 2],
    [payment(1), "issued", 3],
  ]);
});

test("panel: a fresh debt wears an hourglass, an overdue one the alert sign", async (root) => {
  await mount(root, memoryStore(seed()));
  const lisa = chip(row(root, "Быстрая лиса"), "panel.badge.debt", "warning");
  assertEquals(shown(lisa), true, "yellow debt badge");
  assertEquals(lisa?.querySelector("use")?.getAttribute("href"), "#i-hourglass");
  const lan = chip(row(root, "Грациозная лань"), "panel.badge.debt", "error");
  assertEquals(shown(lan), true, "red debt badge");
  assertEquals(lan?.querySelector("use")?.getAttribute("href"), "#i-alert");
});

test("panel: debt past the blocks keeps the alert sign, debt inside a block the hourglass", async (root) => {
  await mount(root, memoryStore(pastBlocks()));
  const ez = chip(row(root, "Сонный ёж"), "panel.badge.debt", "error");
  assertEquals(shown(ez), true, "red debt badge");
  assertEquals(ez?.querySelector("use")?.getAttribute("href"), "#i-alert");
  const vorona = chip(row(root, "Ворона"), "panel.badge.debt", "warning");
  assertEquals(shown(vorona), true, "yellow debt badge");
  assertEquals(vorona?.querySelector("use")?.getAttribute("href"), "#i-hourglass");
});

test("panel: every icon of the page names a symbol of its sprite", () => {
  const doc = pageDocument();
  const missing = [...doc.querySelectorAll("use")]
    .map((u) => u.getAttribute("href") ?? "")
    .filter((href) => !(doc.querySelector(href) instanceof SVGSymbolElement));
  assertEquals(missing, []);
  return Promise.resolve();
});

// Red and yellow are for debts and few lessons left; a client whose blocks
// ended owes nothing (user, 2026-12-26).
test("panel, card: «блок кончился» has the colour of money to come, not of a debt", () => {
  const row = pageElement("panel").querySelector("[data-list='panel.rows'] > template");
  if (!(row instanceof HTMLTemplateElement)) {
    throw new Error("no row template");
  }
  for (const root of [row.content, pageElement("client")]) {
    const chip = root.querySelector('[data-t="panel.badge.ended"]')?.closest(".chip");
    assertEquals(chip?.classList.contains("info"), true);
    assertEquals(chip?.classList.contains("error"), false);
    assertEquals(chip?.classList.contains("warning"), false);
  }
});

test("panel: the mark is taken off where it was put, by the same place of the row", async (root) => {
  const store = memoryStore(seed());
  await mount(root, store);
  const lev = () => row(root, "Мощный лев");
  assertEquals(shown(action(lev(), "action.unhold")), false, "nothing held yet");
  action(lev(), "action.held")?.click();
  await until(() => shown(action(lev(), "action.unhold")), "held: the button turns");
  assertEquals(shown(action(lev(), "action.held")), false, "one button at a time");
  const mark = (await store.all()).at(-1);
  action(lev(), "action.unhold")?.click();
  await until(() => shown(action(lev(), "action.held")), "back");
  assertEquals(shown(action(lev(), "action.unhold")), false);
  const voided = (await store.all()).at(-1);
  assertEquals(voided?.type === "event.voided" ? voided.data : voided, {
    event_id: mark?.id,
    reason: "",
  });
  assertEquals(unmarked, 1, "the master is told");
});

test("panel: a block not paid yet waits for its payment, in words and with «Оплата», not as a debt", async (root) => {
  const j = journal();
  j.client(1, "Тукан");
  j.block(1, 1, 5, T0, { price: 500_000 });
  j.lesson(1, 1, NOW + DAY);
  j.client(2, "Сова");
  j.block(2, 2, 5, T0, { price: 500_000 });
  j.paid(1, 2, 2, 5, { amount: 500_000 });
  await mount(root, memoryStore(j.events));
  const awaiting = (li: HTMLElement) => shown(li.querySelector('[data-t="panel.row.awaiting"]'));
  const tukan = row(root, "Тукан");
  assertEquals(awaiting(tukan), true);
  assertEquals(shown(action(tukan, "action.payment")), true);
  assertEquals(shown(chip(tukan, "panel.badge.of", "ok")), true, "in order otherwise");
  assertEquals(awaiting(row(root, "Сова")), false, "paid");
  assertEquals(shown(action(row(root, "Сова"), "action.payment")), false);
});

test("panel: the archive is a folded line under the list, by the alphabet, out of the search", async (root) => {
  const j = journal();
  for (const [i, alias] of [...MORE, "Ёж", "Жук", "Зебра", "Ибис"].entries()) {
    j.client(1 + i, alias);
  }
  const line = () => root.querySelector("#panel .archive");
  const archive = () =>
    [...root.querySelectorAll("[data-list='panel.archive.rows'] [data-field=alias]")].map(
      (b) => b.textContent,
    );
  const store = memoryStore(j.events);
  const panel = await mount(root, store);
  assertEquals(shown(line()), false, "no archive, no line");
  const before = j.events.length;
  j.clientChanged(7, "archived");
  j.clientChanged(8, "archived");
  j.clientChanged(2, "archived");
  for (const e of j.events.slice(before)) {
    await store.append([e]);
  }
  await panel.refresh();
  assertEquals(shown(line()), true);
  assertEquals(line()?.hasAttribute("open"), false, "folded");
  assertEquals(line()?.querySelector("[data-field='panel.archive.count']")?.textContent, "3");
  assertEquals(archive(), ["Бобр", "Ёж", "Журавль"]);
  assertEquals(aliases(root).length, 8, "out of the list");
  assertEquals(shown(root.querySelector("#panel-tools")), false, "and out of its count");
});

test("panel: a payment of a client in the archive still waits for its receipt", async (root) => {
  const j = journal();
  j.client(1, "Лев");
  j.block(1, 1, 5, T0, { price: 500_000 });
  j.paid(1, 1, 1, 5, { amount: 500_000, receipt: "pending" });
  j.clientChanged(1, "archived");
  await mount(root, memoryStore(j.events));
  assertEquals(
    [...root.querySelectorAll("[data-list='panel.checks.rows'] [data-field=alias]")].map(
      (b) => b.textContent,
    ),
    ["Лев"],
  );
  assertEquals(note(root, "panel.empty"), true, "nobody in work");
});
