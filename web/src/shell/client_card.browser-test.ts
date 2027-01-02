// The client card connected through bind, on the real markup of
// static/index.html with the real catalog, next to the panel it opens from:
// the card of the row's client, its actions as a list, «Состоялось» and the
// undo of a mark, and nothing left of the static sample.
import appCss from "../../static/app.css" with { type: "text" };
import beerCss from "../../static/vendor/beercss/beer.min.css" with { type: "text" };
import { connect } from "../bind/bind.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import { client, DAY, journal, lesson, ms, must, T0, uuid } from "../domain/fixture_test.ts";
import { deviceId, eventId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { h, until } from "../testing/dom.ts";
import { pageDocument, pageElement } from "../testing/page.ts";
import { clientCardScreen } from "./client_card.ts";
import { catalogOf } from "./i18n.ts";
import { panelScreen, resetTools } from "./panel.ts";
import { serial } from "./serial.ts";
import { sketchSubmits } from "./sketch.ts";
import { type JournalStore, memoryStore } from "./store.ts";

// 2026-12-11 09:00 UTC, 12:00 in Moscow.
const NOW = T0 + 10 * DAY;
const DEVICE = must(deviceId(uuid(8003)));
const catalog = catalogOf(ru);

// Весёлый дельфин: 5 lessons for 7 500 ₽, 4 paid; two held, one now, one in
// two days; notes of two lines. Тихий кит: nothing but the name.
function seedJournal(): ReturnType<typeof journal> {
  const j = journal();
  j.client(1, "Весёлый дельфин", { notes: "Колено: без глубоких приседов.\nПишет в Telegram." });
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.paid(1, 1, 1, 4, { amount: 600_000 });
  j.lesson(1, 1, T0 + DAY);
  j.completed(1, { occurredAt: T0 + DAY });
  j.lesson(2, 1, T0 + 2 * DAY);
  j.completed(2, { occurredAt: T0 + 2 * DAY });
  j.lesson(3, 1, NOW);
  j.lesson(4, 1, NOW + 2 * DAY);
  j.client(2, "Тихий кит");
  return j;
}

function seed(): readonly JournalEvent[] {
  return seedJournal().events;
}

async function mount(root: HTMLElement, store: JournalStore) {
  root.append(...["panel", "client", "confirm", "void-payment", "archive-client"].map(pageElement));
  const log: string[] = [];
  let events = 0;
  let panelView: Parameters<Parameters<typeof panelScreen>[0]["show"]>[0] | undefined;
  let cardView: Parameters<Parameters<typeof clientCardScreen>[0]["show"]>[0] | undefined;
  const draw = (): void => {
    if (panelView !== undefined && cardView !== undefined) {
      ui.render({ panel: panelView, client: cardView });
    }
  };
  const writes = serial();
  const envelope = {
    store,
    writes,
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
    onHeld: () => Promise.resolve(),
    onUnmarked: () => undefined,
    resetTools: () => resetTools(root),
    show: (view) => {
      panelView = view;
      draw();
    },
  });
  const card = clientCardScreen({
    ...envelope,
    openScreen: () => log.push(`open ${title(root)}`),
    openPayment: (client, start) => {
      log.push(`payment ${client} ${start}`);
      return Promise.resolve();
    },
    newLesson: (client) => {
      log.push(`lesson ${client}`);
      return Promise.resolve();
    },
    onUnmarked: () => log.push("unmarked"),
    askVoidPayment: () => {
      question(root).showModal();
      log.push("ask");
    },
    onVoided: (what) => log.push(`voided ${what}`),
    askArchive: () => {
      archiveQuestion(root).showModal();
      log.push("ask archive");
    },
    onArchived: (isArchived) => log.push(isArchived ? "archived" : "restored"),
    onChanged: async () => {
      log.push("changed");
      await panel.refresh();
    },
    show: (view) => {
      cardView = view;
      draw();
    },
  });
  cardView = card.initial;
  const ui = connect(root, {
    catalog,
    actions: {
      ...panel.actions,
      ...card.actions,
      openPayment: () => undefined,
      back: () => undefined,
    },
    submits: { ...sketchSubmits },
  });
  await panel.refresh();
  return { log: () => log, card, view: () => cardView };
}

// The dialog of «Отменить оплату».
function question(root: HTMLElement): HTMLDialogElement {
  const el = root.querySelector("#void-payment");
  if (!(el instanceof HTMLDialogElement)) {
    throw new Error("no #void-payment");
  }
  return el;
}

// The dialog of «В архив».
function archiveQuestion(root: HTMLElement): HTMLDialogElement {
  const el = root.querySelector("#archive-client");
  if (!(el instanceof HTMLDialogElement)) {
    throw new Error("no #archive-client");
  }
  return el;
}

function title(root: HTMLElement): string {
  return root.querySelector("#client h1")?.textContent ?? "";
}

function shown(el: Element | null): boolean {
  return el !== null && el.closest("[hidden]") === null;
}

// The «Состоялось» switch of a row: its checkbox.
function toggle(el: ParentNode): HTMLInputElement | null {
  return el.querySelector<HTMLInputElement>('label.switch input[type="checkbox"]');
}

// The text of a node without its hidden parts.
function visibleText(n: Node): string {
  if (n instanceof Element && n.hasAttribute("hidden")) {
    return "";
  }
  if (n.nodeType === Node.TEXT_NODE) {
    return n.textContent ?? "";
  }
  return [...n.childNodes].map(visibleText).join("");
}

// The words of the visible elements under el, one line each, as read.
function lines(el: Element | null, selector: string): string[] {
  return [...(el?.querySelectorAll<HTMLElement>(selector) ?? [])]
    .filter(shown)
    .map((e) => visibleText(e).replace(/\s+/g, " ").trim());
}

// The badge of the summary: its word and its numbers, as the master reads it.
function badge(root: HTMLElement): string {
  const chips = [...section(root, "client.summary").querySelectorAll(".chip")].filter(shown);
  return chips
    .map((c) =>
      [...c.querySelectorAll("span")]
        .filter(shown)
        .map((s) => s.textContent)
        .join(" "),
    )
    .join();
}

function row(root: HTMLElement, alias: string): HTMLElement {
  for (const li of root.querySelectorAll<HTMLElement>("[data-list='panel.rows'] > li")) {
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

function section(root: HTMLElement, key: string): HTMLElement {
  const found = root.querySelector(`#client [data-t="${key}"]`)?.closest<HTMLElement>("section");
  if (found === null || found === undefined) {
    throw new Error(`no section ${key}`);
  }
  return found;
}

async function openCard(
  root: HTMLElement,
  alias: string,
  log: () => string[],
): Promise<HTMLElement> {
  const seen = log().length;
  const link = row(root, alias).querySelector<HTMLElement>("a");
  if (link === null) {
    throw new Error(`no link in the row ${alias}`);
  }
  let prevented = false;
  root.addEventListener(
    "click",
    (e) => {
      prevented = e.defaultPrevented;
    },
    { once: true },
  );
  link.click();
  assertEquals(prevented, true, "the card opens itself, not the link");
  await until(() => log().length > seen, "the card opens");
  const card = root.querySelector<HTMLElement>("#client");
  if (card === null) {
    throw new Error("no #client");
  }
  return card;
}

test("card: a row opens the card of its client, its name in the title", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openCard(root, "Тихий кит", screen.log);
  assertEquals(screen.log(), ["open Тихий кит"], "the card is filled before the screen shows");
  await openCard(root, "Весёлый дельфин", screen.log);
  assertEquals(screen.log().at(-1), "open Весёлый дельфин");
});

test("card: a debt shows its sum after a dot, a debt of no sum shows none", async (root) => {
  const j = journal();
  // Должница: 4 lessons for 5 600 ₽ bought to pay later, all 4 held.
  j.client(1, "Должница");
  j.block(1, 1, 4, T0, { price: 560_000 });
  for (let n = 1; n <= 4; n++) {
    j.lesson(n, 1, T0 + n * DAY);
    j.completed(n, { occurredAt: T0 + n * DAY });
  }
  // Даром: a block at no price, one lesson held.
  j.client(2, "Даром");
  j.block(2, 2, 5, T0);
  j.lesson(5, 2, T0 + DAY);
  j.completed(5, { occurredAt: T0 + DAY });
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Должница", screen.log);
  // The sum comes with the locale's no-break spaces.
  assertEquals(badge(root).replace(/\s/g, " "), "долг 4 · 5 600 ₽");
  await openCard(root, "Даром", screen.log);
  assertEquals(badge(root), "долг 1");
});

test("card: the summary, the blocks, the lessons to come, the notes, the history", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  const card = await openCard(root, "Весёлый дельфин", screen.log);
  const summary = section(root, "client.summary");
  assertEquals(badge(root).replace(/\s/g, " "), "проведено 2 из 5,ждёт оплаты · 1 500 ₽");
  assertEquals(lines(summary, "p.small-text"), ["следующий: пт 12:00"]);
  assertEquals(lines(section(root, "client.blocks"), "summary"), [
    "Блок на 5 · осталось 3 · не оплачено 1 500 ₽",
  ]);
  assertEquals(
    section(root, "client.blocks").querySelector("details")?.open,
    false,
    "the block's table is closed until a touch",
  );
  assertEquals(lines(section(root, "client.blocks"), "dl > div"), [
    "Куплено 5",
    "Отхожено 2",
    "Осталось 3",
    "Оплачено 4",
    "Получено 6 000 ₽",
    "Цена за все 7 500 ₽",
  ]);
  assertEquals(shown(section(root, "client.blocksPast")), false, "no past blocks");
  assertEquals(lines(section(root, "client.nextLessons"), "li"), ["вс 12:00"]);
  assertEquals(
    section(root, "client.notes").querySelector("[data-field]")?.textContent,
    "Колено: без глубоких приседов.\nПишет в Telegram.",
  );
  assertEquals(history(root), ["11.12, 12:00 -", "03.12, 12:00 +", "02.12, 12:00 +"]);
  assertEquals(card.textContent?.includes("Аня"), false);
});

test("card: a block paid whole or at no price says what was received, an unpaid one what is not", async (root) => {
  const j = journal();
  j.client(1, "Оплачен");
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.paid(1, 1, 1, 5, { amount: 750_000 });
  j.client(2, "Потом");
  j.block(2, 2, 5, T0, { price: 500_000 });
  j.client(3, "Даром");
  j.block(3, 3, 5, T0);
  const screen = await mount(root, memoryStore(j.events));
  const summary = () => lines(section(root, "client.blocks"), "summary");
  await openCard(root, "Оплачен", screen.log);
  assertEquals(summary(), ["Блок на 5 · осталось 5 · получено 7 500 ₽"]);
  assertEquals(badge(root), "проведено 0 из 5");
  await openCard(root, "Потом", screen.log);
  assertEquals(badge(root).replace(/\s/g, " "), "проведено 0 из 5,ждёт оплаты · 5 000 ₽");
  assertEquals(summary(), ["Блок на 5 · осталось 5 · не оплачено 5 000 ₽"]);
  await openCard(root, "Даром", screen.log);
  assertEquals(summary(), ["Блок на 5 · осталось 5 · получено 0 ₽"]);
});

test("card: a client with nothing yet shows no empty sections", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openCard(root, "Тихий кит", screen.log);
  for (const key of [
    "client.blocks",
    "client.blocksPast",
    "client.nextLessons",
    "client.notes",
    "client.history",
    "client.payments",
  ]) {
    assertEquals(shown(section(root, key)), false, key);
  }
  assertEquals(shown(root.querySelector('#client [data-t="panel.row.next"]')), false);
});

test("card: the actions are a list, an icon and a word in each row, the panel's icons", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  const card = await openCard(root, "Весёлый дельфин", screen.log);
  const actions = card.querySelector('[aria-labelledby="client-actions-title"]');
  assertEquals(actions?.localName, "ul");
  assertEquals(actions?.classList.contains("list"), true);
  const rows = [...(actions?.querySelectorAll(":scope > li") ?? [])]
    .filter(shown)
    .map((li) => [
      li.querySelector("use")?.getAttribute("href"),
      li.querySelector("[data-t]")?.getAttribute("data-t"),
    ]);
  assertEquals(rows, [
    ["#i-coin", "action.payment"],
    ["#i-calendar-plus", "action.newLesson"],
    ["#i-archive", "client.archive"],
  ]);
});

// The card in a frame the width of a small phone, with the page's styles;
// nothing is bound, so the words come from the catalog by hand.
test("card: each action is a row across the list, its word in one line, at 320 px", async (root) => {
  const frame = h("iframe", { srcdoc: "", width: "320", height: "640" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  doc.body.replaceWith(doc.importNode(pageDocument().body, true));
  for (const el of doc.querySelectorAll("[data-cloak]")) {
    el.removeAttribute("data-cloak");
  }
  doc.getElementById("client")?.classList.add("current");
  const list = doc.querySelector('[aria-labelledby="client-actions-title"]');
  const rows = [...(list?.querySelectorAll<HTMLElement>(":scope > li") ?? [])];
  // Payment, new lesson, and both ways of the archive, one shown at a time.
  assertEquals(rows.length, 4);
  for (const li of rows) {
    const word = li.querySelector<HTMLElement>("[data-t]");
    const key = word?.getAttribute("data-t") ?? "";
    if (word !== null) {
      word.textContent = catalog.get(key) ?? "";
    }
    const button = li.querySelector<HTMLElement>("button");
    const width = list?.getBoundingClientRect().width ?? 0;
    assertEquals(button?.getBoundingClientRect().width, width, `${key}: across the list`);
    const icon = li.querySelector("i")?.getBoundingClientRect();
    const text = word?.getBoundingClientRect();
    assertEquals((icon?.right ?? 0) <= (text?.left ?? 0), true, `${key}: the icon on the left`);
    const range = doc.createRange();
    range.selectNodeContents(word ?? doc.body);
    assertEquals(range.getClientRects().length, 1, `${key}: one line`);
  }
});

test("card: no way into what is not there yet: schedule, move, QR, notes", () => {
  const page = pageDocument();
  const card = page.getElementById("client");
  for (const key of ["action.series", "action.reschedule", "action.qr"]) {
    assertEquals(card?.querySelector(`[data-t="${key}"]`), null, key);
  }
  assertEquals(card?.querySelector('[data-t="client.notes"]')?.closest("a, button") ?? null, null);
  // The schedule screens stay in the markup; nothing outside them leads there.
  const series = ["series", "series-when", "series-period"];
  for (const link of page.querySelectorAll("a[href]")) {
    const target = link.getAttribute("href")?.slice(1) ?? "";
    const from = link.closest(".screen")?.id ?? "";
    if (series.includes(target)) {
      assertEquals(series.includes(from), true, `a link to #${target} from #${from}`);
    }
  }
});

test("card: the static sample is gone from the page", () => {
  const text = pageDocument().body.textContent ?? "";
  for (const name of ["Аня", "Марина", "Игорь"]) {
    assertEquals(text.includes(name), false, name);
  }
});

// The rows of the history: the moment and the switch, + on and - off.
function history(root: HTMLElement): string[] {
  return [...section(root, "client.history").querySelectorAll<HTMLElement>("li")].map(
    (li) => `${lines(li, "[data-field=at]").join()} ${toggle(li)?.checked === true ? "+" : "-"}`,
  );
}

// Touches the switch of the row and waits until the other screens are told.
async function flip(li: Element | null | undefined, log: () => string[]): Promise<void> {
  const el = li ? toggle(li) : null;
  if (el === null || !shown(el)) {
    throw new Error("no switch in the row");
  }
  const seen = log().filter((l) => l === "changed").length;
  el.click();
  await until(() => log().filter((l) => l === "changed").length === seen + 1, "the mark");
}

test("card: the switch of a lesson about to start marks it in its place; the card and the panel follow", async (root) => {
  const j = seedJournal();
  j.lesson(5, 1, NOW + DAY / 72);
  const store = memoryStore(j.events);
  const screen = await mount(root, store);
  const card = await openCard(root, "Весёлый дельфин", screen.log);
  const next = section(root, "client.nextLessons");
  assertEquals(lines(next, "li"), ["пт 12:20", "вс 12:00"]);
  await flip(next.querySelector("li"), screen.log);
  const last = (await store.all()).at(-1);
  assertEquals(last?.type === "lesson.completed" ? last.data.lesson_id : null, lesson(5));
  await until(() => badge(root).startsWith("осталось 2,"));
  assertEquals(lines(next, "li"), ["пт 12:20", "вс 12:00"], "the row stays");
  assertEquals(toggle(next)?.checked, true);
  await flip(next.querySelector("li"), screen.log);
  await until(() => badge(root).startsWith("проведено 2 из 5"));
  assertEquals(lines(next, "li"), ["пт 12:20", "вс 12:00"], "and back");
  assertEquals(toggle(next)?.checked, false);
  assertEquals(shown(card), true);
});

test("card: a switch of the history goes off and on again in its place, however old the lesson, no question asked", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openCard(root, "Весёлый дельфин", screen.log);
  const row = (n: number) => section(root, "client.history").querySelectorAll("li").item(n);
  const mark = (await store.all()).find(
    (e) => e.type === "lesson.completed" && e.data.lesson_id === lesson(1),
  );
  // The oldest one, nine days back.
  await flip(row(2), screen.log);
  assertEquals(root.querySelector("dialog")?.open, false, "no question");
  const voided = (await store.all()).at(-1);
  assertEquals(voided?.type === "event.voided" ? voided.data : null, {
    event_id: mark?.id,
    reason: "",
  });
  assertEquals(decodeEvent(JSON.parse(JSON.stringify(voided))).ok, true, "a valid event");
  await until(() => badge(root).startsWith("проведено 1 из 5"));
  assertEquals(history(root), ["11.12, 12:00 -", "03.12, 12:00 +", "02.12, 12:00 -"]);
  await flip(row(2), screen.log);
  const again = (await store.all()).at(-1);
  assertEquals(again?.type === "lesson.completed" ? again.data.lesson_id : null, lesson(1));
  await until(() => badge(root).startsWith("проведено 2 из 5"));
  assertEquals(history(root), ["11.12, 12:00 -", "03.12, 12:00 +", "02.12, 12:00 +"]);
  assertEquals(lines(section(root, "client.nextLessons"), "li"), ["вс 12:00"]);
});

test("card: «Оплата» and «Новое занятие» go with the card's client", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  const card = await openCard(root, "Весёлый дельфин", screen.log);
  const id = uuid(1);
  control(card, "action.payment").click();
  control(card, "action.newLesson").click();
  await until(() => screen.log().length === 3);
  assertEquals(screen.log().slice(1), [`payment ${id} usual`, `lesson ${id}`]);
});

test("card: refresh draws the open card anew from the journal", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openCard(root, "Весёлый дельфин", screen.log);
  // A lesson written elsewhere (the new lesson form).
  const j = seedJournal();
  j.lesson(9, 1, NOW + DAY);
  const added = j.events.at(-1);
  if (added === undefined) {
    throw new Error("no event");
  }
  must(await store.append([added]));
  await screen.card.refresh();
  assertEquals(lines(section(root, "client.nextLessons"), "li"), ["сб 12:00", "вс 12:00"]);
});

test("card: a fresh debt wears an hourglass, an overdue one the alert sign", async (root) => {
  const j = journal();
  // Свежая: owes one, held yesterday.
  j.client(1, "Свежая");
  j.block(1, 1, 4, T0);
  j.lesson(1, 1, NOW - DAY);
  j.completed(1, { occurredAt: NOW - DAY });
  // Просроченная: owes one, held nine days ago.
  j.client(2, "Просроченная");
  j.block(2, 2, 4, T0);
  j.lesson(2, 2, T0 + DAY);
  j.completed(2, { occurredAt: T0 + DAY });
  const screen = await mount(root, memoryStore(j.events));
  const icon = (card: HTMLElement, show: string) => {
    const el = card.querySelector(`[data-show="${show}"]`);
    assertEquals(shown(el), true, show);
    return el?.querySelector("use")?.getAttribute("href");
  };
  const fresh = await openCard(root, "Свежая", screen.log);
  assertEquals(icon(fresh, "client.isDebt"), "#i-hourglass");
  const overdue = await openCard(root, "Просроченная", screen.log);
  assertEquals(icon(overdue, "client.isOverdue"), "#i-alert");
});

// The shown debt chip of the card's summary with this colour, found by its
// word, not by the data-show under test.
function debtChip(card: HTMLElement, colour: string): HTMLElement | null {
  const chips = [...card.querySelectorAll(`[data-t="panel.badge.debt"]`)]
    .map((t) => t.closest<HTMLElement>(".chip"))
    .filter((c): c is HTMLElement => c !== null && shown(c));
  assertEquals(chips.length, 1, "one debt chip shown");
  return chips.find((c) => c.classList.contains(colour)) ?? null;
}

test("card: debt past the blocks keeps the alert sign, a fresh one is a yellow hourglass", async (root) => {
  const j = journal();
  // Сонный ёж: a block of 2 unpaid, 3 attended yesterday — past the block.
  j.client(1, "Сонный ёж");
  j.block(1, 1, 2, T0);
  // Ворона: a block of 2 unpaid, 1 attended yesterday — inside the block.
  j.client(2, "Ворона");
  j.block(2, 2, 2, T0);
  const held = (n: number, c: number) => {
    j.lesson(n, c, NOW - DAY);
    j.completed(n, { occurredAt: NOW - DAY });
  };
  held(1, 1);
  held(2, 1);
  held(3, 1);
  held(4, 2);
  const screen = await mount(root, memoryStore(j.events));
  const ez = debtChip(await openCard(root, "Сонный ёж", screen.log), "error");
  assertEquals(ez?.querySelector("use")?.getAttribute("href"), "#i-alert");
  const vorona = debtChip(await openCard(root, "Ворона", screen.log), "warning");
  assertEquals(vorona?.querySelector("use")?.getAttribute("href"), "#i-hourglass");
});

test("card: the switch is at every started lesson, none at one far ahead, named «Состоялось»", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openCard(root, "Весёлый дельфин", screen.log);
  const next = [...section(root, "client.nextLessons").querySelectorAll("li")];
  assertEquals(
    next.map((li) => shown(toggle(li))),
    [false],
    "none at a lesson too far ahead to mark",
  );
  const past = [...section(root, "client.history").querySelectorAll("li")];
  assertEquals(
    past.map((li) => shown(toggle(li))),
    [true, true, true],
  );
  assertEquals(
    past.map((li) => toggle(li)?.getAttribute("aria-label")),
    ["Состоялось", "Состоялось", "Состоялось"],
    "the screen reader's name",
  );
});

test("card: at most three lessons to come of six planned", async (root) => {
  const j = journal();
  j.client(1, "Ранний гость");
  for (let n = 1; n <= 6; n++) {
    j.lesson(n, 1, NOW + n * DAY);
  }
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Ранний гость", screen.log);
  assertEquals(lines(section(root, "client.nextLessons"), "li").length, 3);
});

test("card: five latest lessons held, «Показать все (N)» shows the rest, a new client starts folded", async (root) => {
  const j = journal();
  const fill = (c: number, alias: string, first: number, count: number) => {
    j.client(c, alias);
    j.block(c, c, count, T0);
    for (let n = first; n < first + count; n++) {
      j.lesson(n, c, T0 + (n - first + 1) * DAY);
      j.completed(n, { occurredAt: T0 + (n - first + 1) * DAY });
    }
  };
  fill(1, "Первый", 1, 7);
  fill(2, "Второй", 20, 7);
  fill(3, "Третий", 40, 5);
  const screen = await mount(root, memoryStore(j.events));
  const first = await openCard(root, "Первый", screen.log);
  const history = section(root, "client.history");
  assertEquals(lines(history, "li").length, 5, "five latest");
  const all = control(first, "client.history.all");
  assertEquals(shown(all), true, "the rest waits behind a word");
  assertEquals(visibleText(all).replace(/\s+/g, " ").trim(), "Показать все (7)");
  all.click();
  await until(() => lines(history, "li").length === 7, "the rest shows");
  assertEquals(shown(control(first, "client.history.all")), false, "nothing more to show");
  // Another client's card starts folded again.
  const second = await openCard(root, "Второй", screen.log);
  assertEquals(lines(section(root, "client.history"), "li").length, 5);
  assertEquals(shown(control(second, "client.history.all")), true);
  // Exactly five: there is nothing behind the list.
  const fifth = await openCard(root, "Третий", screen.log);
  assertEquals(lines(section(root, "client.history"), "li").length, 5);
  assertEquals(shown(control(fifth, "client.history.all")), false);
});

test("card: notes of five lines fold to two, a touch opens them, another folds", async (root) => {
  const j = journal();
  j.client(1, "Болтливый кот", { notes: "раз\nдва\nтри\nчетыре\nпять" });
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Болтливый кот", screen.log);
  const notes = section(root, "client.notes").querySelector("[data-field]");
  if (!(notes instanceof HTMLElement)) {
    throw new Error("no notes");
  }
  assertEquals(notes.classList.contains("open"), false, "folded from the start");
  notes.click();
  await until(() => notes.classList.contains("open"), "the notes open");
  notes.click();
  await until(() => !notes.classList.contains("open"), "the notes fold");
});

test("card: the notes style folds long text to two lines and leaves a short one as it is", async (root) => {
  const frame = h("iframe", { srcdoc: "", width: "320", height: "640" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  const notes = doc.createElement("p");
  notes.className = "notes";
  notes.textContent = "раз\nдва\nтри\nчетыре\nпять";
  doc.body.append(notes);
  const folded = notes.getBoundingClientRect().height;
  notes.classList.add("open");
  assertEquals(notes.getBoundingClientRect().height > folded, true, "the whole text shows");
  notes.classList.remove("open");
  assertEquals(notes.getBoundingClientRect().height, folded, "back to two lines");
  notes.textContent = "раз\nдва";
  const two = notes.getBoundingClientRect().height;
  notes.classList.add("open");
  assertEquals(notes.getBoundingClientRect().height, two, "a short text stays as it is");
});

test("card: the past blocks fold into one line with their count", async (root) => {
  const j = journal();
  j.client(1, "Бывалый");
  for (const n of [1, 2]) {
    j.block(n, 1, 1, T0 + n * DAY);
    j.paid(n, 1, n, 1);
    j.lesson(n, 1, T0 + n * DAY);
    j.completed(n, { occurredAt: T0 + n * DAY });
  }
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Бывалый", screen.log);
  const past = section(root, "client.blocksPast");
  assertEquals(lines(past, ":scope > details > summary"), ["Прошлые блоки (2)"]);
  assertEquals(past.querySelector("details")?.open, false, "closed until a touch");
});

// The order of the history folded and open, the
// word «Показать все» from six on, the count of past blocks next to a current
// one, the notes folded to exactly two lines.

test("card: the history keeps its order folded and open; «Показать все» from six", async (root) => {
  const j = journal();
  const fill = (c: number, alias: string, first: number, count: number) => {
    j.client(c, alias);
    j.block(c, c, count, T0);
    for (let n = first; n < first + count; n++) {
      j.lesson(n, c, T0 + (n - first + 1) * DAY);
      j.completed(n, { occurredAt: T0 + (n - first + 1) * DAY });
    }
  };
  fill(1, "Порядок", 1, 7);
  fill(2, "Шестой", 20, 6);
  const screen = await mount(root, memoryStore(j.events));
  const card = await openCard(root, "Порядок", screen.log);
  const history = section(root, "client.history");
  const folded = lines(history, "li");
  control(card, "client.history.all").click();
  await until(() => lines(history, "li").length === 7, "the rest shows");
  const all = lines(history, "li");
  assertEquals(folded, all.slice(0, 5), "folded: the five latest, as in the whole list");
  assertEquals(
    all,
    [...all].sort((a, b) => b.localeCompare(a)),
    "the latest first",
  );
  const six = await openCard(root, "Шестой", screen.log);
  assertEquals(lines(section(root, "client.history"), "li").length, 5);
  assertEquals(
    shown(control(six, "client.history.all")),
    true,
    "six held: one waits behind the word",
  );
});

test("card: «Прошлые блоки (N)» counts the past blocks only, not the current one", async (root) => {
  const j = journal();
  j.client(1, "Бывалый");
  for (const n of [1, 2]) {
    j.block(n, 1, 1, T0 + n * DAY);
    j.paid(n, 1, n, 1);
    j.lesson(n, 1, T0 + n * DAY);
    j.completed(n, { occurredAt: T0 + n * DAY });
  }
  j.block(3, 1, 5, T0 + 3 * DAY);
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Бывалый", screen.log);
  assertEquals(
    lines(section(root, "client.blocks"), ":scope > ul > li > details > summary").length,
    1,
  );
  assertEquals(lines(section(root, "client.blocksPast"), ":scope > details > summary"), [
    "Прошлые блоки (2)",
  ]);
});

test("card: folded notes show exactly two lines", async (root) => {
  const frame = h("iframe", { srcdoc: "", width: "320", height: "640" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  const notes = doc.createElement("p");
  notes.className = "notes";
  doc.body.append(notes);
  notes.textContent = "раз\nдва";
  const two = notes.getBoundingClientRect().height;
  notes.textContent = "раз\nдва\nтри\nчетыре\nпять";
  assertEquals(notes.getBoundingClientRect().height, two, "five lines fold to the height of two");
});

// Everything folded on the card folds again for
// another client, and stays as the master left it while the card draws anew.

test("card: «Прошлые блоки» stay open while the card draws anew, another client starts folded", async (root) => {
  const j = journal();
  for (const [c, alias] of [
    [1, "Бывалый"],
    [2, "Старожил"],
  ] as const) {
    j.client(c, alias);
    const lesson = c * 10;
    j.block(lesson, c, 1, T0 + c * DAY);
    j.paid(lesson, c, lesson, 1);
    j.lesson(lesson, c, T0 + c * DAY);
    j.completed(lesson, { occurredAt: T0 + c * DAY });
  }
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Бывалый", screen.log);
  const details = () => {
    const d = section(root, "client.blocksPast").querySelector(":scope > details");
    if (!(d instanceof HTMLDetailsElement)) {
      throw new Error("no past blocks");
    }
    return d;
  };
  details().querySelector("summary")?.click();
  await until(() => screen.view()?.pastOpen === true, "a touch opens them, the screen knows");
  await screen.card.refresh();
  assertEquals(details().open, true, "the card drawn anew keeps them open");
  await openCard(root, "Старожил", screen.log);
  await until(() => !details().open, "another client's start folded");
});

test("card: opened notes fold again for another client", async (root) => {
  const j = journal();
  j.client(1, "Болтливый кот", { notes: "раз\nдва\nтри\nчетыре\nпять" });
  j.client(2, "Болтливый пёс", { notes: "один\nдва\nтри\nчетыре\nпять" });
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Болтливый кот", screen.log);
  const notes = () => {
    const n = section(root, "client.notes").querySelector("[data-field]");
    if (!(n instanceof HTMLElement)) {
      throw new Error("no notes");
    }
    return n;
  };
  notes().click();
  await until(() => notes().classList.contains("open"), "the notes open");
  await openCard(root, "Болтливый пёс", screen.log);
  assertEquals(notes().textContent, "один\nдва\nтри\nчетыре\nпять", "the other client's notes");
  assertEquals(notes().classList.contains("open"), false, "folded again");
});

// The rows of the payments as read: the sum and the moment.
function payments(root: HTMLElement): string[] {
  return lines(section(root, "client.payments"), "summary").map((l) => l.replace(/\s/g, " "));
}

// «Отменить оплату» of the n-th payment; waits for its question.
async function askVoid(root: HTMLElement, n: number): Promise<HTMLDialogElement> {
  const li = section(root, "client.payments").querySelectorAll("li")[n];
  if (li === undefined) {
    throw new Error(`no payment ${n}`);
  }
  control(li, "client.payment.void").click();
  await until(() => question(root).open, "the question");
  return question(root);
}

// The client owes for two lessons of five, then pays by mistake.
function paidByMistake(receipt: "pending" | "issued") {
  const j = journal();
  j.client(1, "Лев");
  j.block(1, 1, 5, T0, { price: 500_000 });
  for (let n = 1; n <= 2; n++) {
    j.lesson(n, 1, T0 + n * DAY);
    j.completed(n, { occurredAt: T0 + n * DAY });
  }
  const paid = j.paid(1, 1, 1, 2, { amount: 200_000, paidAt: NOW - DAY, receipt });
  return { events: j.events, paid };
}

test("card: a payment says its sum, moment, lessons and receipt", async (root) => {
  const screen = await mount(root, memoryStore(paidByMistake("pending").events));
  await openCard(root, "Лев", screen.log);
  assertEquals(payments(root), ["2 000 ₽ · 10.12, 12:00"]);
  assertEquals(lines(section(root, "client.payments"), "dl > div"), ["Занятий 2", "Чек ещё нет"]);
});

test("card: «Отменить оплату» asks with the client and the sum; «Нет» writes nothing, «Да» gives the debt back", async (root) => {
  const { events, paid } = paidByMistake("pending");
  const store = memoryStore(events);
  const screen = await mount(root, store);
  await openCard(root, "Лев", screen.log);
  assertEquals(badge(root).replace(/\s/g, " "), "проведено 2 из 5,ждёт оплаты · 3 000 ₽");
  const ask = await askVoid(root, 0);
  assertEquals(
    lines(ask, "p").map((l) => l.replace(/\s/g, " ")),
    ["Лев · 2 000 ₽ · 10.12, 12:00"],
    "no word of a receipt that is not there",
  );
  control(ask, "confirm.no").click();
  await until(() => !ask.open, "closed");
  assertEquals((await store.all()).length, events.length);

  await askVoid(root, 0);
  control(ask, "confirm.yes").click();
  await until(() => screen.log().includes("voided payment"), "voided");
  assertEquals(ask.open, false);
  const last = (await store.all()).at(-1);
  assertEquals(last?.type === "event.voided" && last.data.event_id === paid, true);
  assertEquals(decodeEvent(last).ok, true);
  assertEquals(shown(section(root, "client.payments")), false);
  assertEquals(badge(root).replace(/\s/g, " "), "долг 2 · 2 000 ₽");
  const view = screen.view();
  assertEquals([view?.hasDebt, view?.isAwaiting, view?.isSettled], [true, false, false]);
  assertEquals(screen.log().slice(-2), ["changed", "voided payment"], "the other screens follow");
});

test("card: a payment with its receipt marked warns that the receipt is cancelled apart", async (root) => {
  const screen = await mount(root, memoryStore(paidByMistake("issued").events));
  await openCard(root, "Лев", screen.log);
  const ask = await askVoid(root, 0);
  assertEquals(lines(ask, "p")[1], ru["client.payment.void.receipt"]);
  control(ask, "confirm.no").click();
});

test("card: a block sold with the cancelled payment stays unpaid and is then removed", async (root) => {
  const j = journal();
  j.client(1, "Лев");
  const sold = j.block(1, 1, 5, T0, { price: 500_000 });
  j.paid(1, 1, 1, 5, { amount: 500_000 });
  const store = memoryStore(j.events);
  const screen = await mount(root, store);
  await openCard(root, "Лев", screen.log);
  const blocks = section(root, "client.blocks");
  const remove = () => control(blocks, "client.block.remove");
  assertEquals(shown(remove()), false, "a paid block is not removed");
  const ask = await askVoid(root, 0);
  control(ask, "confirm.yes").click();
  await until(() => screen.log().includes("voided payment"), "voided");
  assertEquals(lines(blocks, "summary"), ["Блок на 5 · осталось 5 · не оплачено 5 000 ₽"]);
  assertEquals(shown(remove()), true);
  remove().click();
  const confirm = root.querySelector<HTMLDialogElement>("#confirm");
  await until(() => confirm?.open === true, "the question");
  control(confirm ?? root, "confirm.yes").click();
  await until(() => screen.log().includes("voided block"), "removed");
  const last = (await store.all()).at(-1);
  assertEquals(last?.type === "event.voided" && last.data.event_id === sold, true);
  assertEquals(shown(blocks), false);
  assertEquals(screen.view()?.isSettled, true);
});

test("card: a block with a lesson taken is not removed", async (root) => {
  const screen = await mount(root, memoryStore(seed()));
  await openCard(root, "Весёлый дельфин", screen.log);
  assertEquals(shown(control(section(root, "client.blocks"), "client.block.remove")), false);
});

test("card: five latest payments, «Показать все (N)» shows the rest", async (root) => {
  const j = journal();
  j.client(1, "Лев");
  j.block(1, 1, 10, T0, { price: 700_000 });
  for (let n = 1; n <= 7; n++) {
    j.paid(n, 1, 1, 1, { amount: n * 100_000, paidAt: T0 + n * DAY });
  }
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Лев", screen.log);
  assertEquals(payments(root).length, 5);
  assertEquals(payments(root)[0]?.startsWith("7 000 ₽"), true);
  const all = section(root, "client.payments").querySelector<HTMLElement>(
    '[data-action="showAllPayments"]',
  );
  assertEquals(all?.textContent, "Показать все (7)");
  all?.click();
  await until(() => payments(root).length === 7, "all of them");
  assertEquals(shown(all), false);
});

test("card: a block that got a lesson while its question stood open is not removed", async (root) => {
  const j = journal();
  j.client(1, "Лев");
  j.block(1, 1, 5, T0, { price: 500_000 });
  j.lesson(1, 1, T0 + DAY);
  const store = memoryStore(j.events);
  const screen = await mount(root, store);
  await openCard(root, "Лев", screen.log);
  control(section(root, "client.blocks"), "client.block.remove").click();
  const confirm = root.querySelector<HTMLDialogElement>("#confirm");
  await until(() => confirm?.open === true, "the question");
  const before = j.events.length;
  j.completed(1);
  const mark = j.events.at(-1);
  if (mark === undefined) {
    throw new Error("fixture");
  }
  await store.append([mark]);
  control(confirm ?? root, "confirm.yes").click();
  await until(() => screen.view()?.blocks[0]?.attended === 1, "the card drawn anew");
  assertEquals((await store.all()).length, before + 1, "nothing voided");
  assertEquals(screen.log().includes("voided block"), false);
});

test("card: every question of the page stands inside a window of 320 px", async (root) => {
  const frame = h("iframe", { srcdoc: "", width: "320", height: "640" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  doc.body.replaceWith(doc.importNode(pageDocument().body, true));
  for (const el of doc.querySelectorAll("[data-cloak]")) {
    el.removeAttribute("data-cloak");
  }
  const dialogs = [...doc.querySelectorAll("dialog")];
  assertEquals(dialogs.map((d) => d.id).sort(), ["archive-client", "confirm", "void-payment"]);
  for (const d of dialogs) {
    d.showModal();
    // Without the opening move: its end is what counts.
    d.style.transition = "none";
    const box = d.getBoundingClientRect();
    assertEquals(box.left >= 0 && box.right <= 320, true, `${d.id}: ${box.left}..${box.right}`);
    d.close();
  }
});

function actionKeys(root: HTMLElement): (string | null | undefined)[] {
  return [...root.querySelectorAll("#client .card-actions > li")]
    .filter(shown)
    .map((li) => li.querySelector("[data-t]")?.getAttribute("data-t"));
}

function archived(root: HTMLElement): string[] {
  return [...root.querySelectorAll("[data-list='panel.archive.rows'] > li")].map((li) =>
    visibleText(li).replace(/\s+/g, " ").trim(),
  );
}

test("card: a client with nothing open goes to the archive at once, and back", async (root) => {
  const store = memoryStore(seed());
  const screen = await mount(root, store);
  await openCard(root, "Тихий кит", screen.log);
  control(root, "client.archive").click();
  await until(() => screen.log().includes("archived"), "archived");
  assertEquals(screen.log().includes("ask archive"), false, "nothing to warn of");
  assertEquals(screen.log().slice(-2), ["changed", "archived"], "the other screens follow");
  const last = (await store.all()).at(-1);
  assertEquals(
    [last?.type, last?.data],
    ["client.changed", { client_id: client(2), status: "archived" }],
  );
  assertEquals(decodeEvent(last).ok, true);
  assertEquals(archived(root), ["Тихий кит"]);
  assertEquals(title(root), "Тихий кит", "the card stays open");
  assertEquals(lines(root.querySelector("#client"), ".chip"), ["в архиве"]);
  assertEquals(actionKeys(root), ["action.payment", "client.restore"]);

  control(root, "client.restore").click();
  await until(() => screen.log().includes("restored"), "restored");
  assertEquals(archived(root), []);
  assertEquals(row(root, "Тихий кит").localName, "li");
  assertEquals(actionKeys(root), ["action.payment", "action.newLesson", "client.archive"]);
});

test("card: «В архив» warns of the lessons to come, those paid ahead and the debt", async (root) => {
  const store = memoryStore(seed());
  const before = (await store.all()).length;
  const screen = await mount(root, store);
  await openCard(root, "Весёлый дельфин", screen.log);
  control(root, "client.archive").click();
  const ask = archiveQuestion(root);
  await until(() => ask.open, "the question");
  assertEquals(lines(ask, "p"), [
    "Весёлый дельфин",
    "Оплачено, но не проведено: 2",
    "Занятий впереди: 1. Они уйдут из расписания и вернутся вместе с клиентом.",
  ]);
  control(ask, "confirm.no").click();
  await until(() => !ask.open, "closed");
  assertEquals((await store.all()).length, before, "«Нет» writes nothing");

  control(root, "client.archive").click();
  await until(() => ask.open, "the question again");
  control(ask, "confirm.yes").click();
  await until(() => screen.log().includes("archived"), "archived");
  assertEquals(archived(root), ["Весёлый дельфин"]);
  assertEquals(shown(section(root, "client.nextLessons")), false, "no lessons to come");
  assertEquals(history(root).length, 3, "the history stays");

  control(root, "client.restore").click();
  await until(() => screen.log().includes("restored"), "restored");
  assertEquals(lines(section(root, "client.nextLessons"), "li"), ["вс 12:00"], "back again");
});

test("card: a debtor in the archive keeps the debt in sight, no new block is offered", async (root) => {
  const j = journal();
  j.client(1, "Должник");
  j.block(1, 1, 1, T0, { price: 100_000 });
  j.block(2, 1, 2, T0, { price: 200_000 });
  for (let n = 1; n <= 3; n++) {
    j.lesson(n, 1, T0 + n * DAY);
    j.completed(n, { occurredAt: T0 + n * DAY });
  }
  const screen = await mount(root, memoryStore(j.events));
  await openCard(root, "Должник", screen.log);
  control(root, "client.archive").click();
  const ask = archiveQuestion(root);
  await until(() => ask.open, "the question");
  assertEquals(
    lines(ask, "p").map((l) => l.replace(/\s/g, " ")),
    ["Должник", "Долг: 3 · 3 000 ₽"],
  );
  control(ask, "confirm.yes").click();
  await until(() => screen.log().includes("archived"), "archived");
  assertEquals(archived(root), ["Должник долг 3"]);
  assertEquals(shown(root.querySelector('#client [data-t="client.offer"]')), false);
});

// Nothing is bound in the frame: every badge is there at once, the words come
// from the catalog by hand, the numbers are long ones.
test("card: the badges and the line of a block wrap inside a window of 320 px", async (root) => {
  const frame = h("iframe", { srcdoc: "", width: "320", height: "640" });
  const loaded = new Promise((resolve) => frame.addEventListener("load", resolve, { once: true }));
  root.append(frame);
  await loaded;
  const doc = frame instanceof HTMLIFrameElement ? frame.contentDocument : null;
  const view = doc?.defaultView;
  if (!doc || !view) {
    throw new Error("no frame document");
  }
  doc.adoptedStyleSheets = [beerCss, appCss].map((css) => {
    const sheet = new view.CSSStyleSheet();
    sheet.replaceSync(css);
    return sheet;
  });
  doc.body.replaceWith(doc.importNode(pageDocument().body, true));
  for (const el of doc.querySelectorAll("[data-cloak]")) {
    el.removeAttribute("data-cloak");
  }
  doc.getElementById("client")?.classList.add("current");
  const list = doc.querySelector("#client [data-list='client.blocks']");
  const template = list?.querySelector("template");
  if (!list || !template) {
    throw new Error("no blocks");
  }
  list.append(doc.importNode(template.content, true));
  for (const el of doc.querySelectorAll("#client [data-t]")) {
    el.textContent = catalog.get(el.getAttribute("data-t") ?? "") ?? "";
  }
  for (const el of doc.querySelectorAll("#client [data-field]")) {
    const isSum = /money|awaiting|unpaid|received|price/i.test(el.getAttribute("data-field") ?? "");
    el.textContent = isSum ? "13 000 ₽" : "10";
  }
  const chips = [...doc.querySelectorAll("#client .chip")];
  const line = list.querySelector("summary > .max");
  assertEquals([chips.length > 3, line !== null], [true, true]);
  for (const el of [...chips, ...(line === null ? [] : [line])]) {
    const range = doc.createRange();
    range.selectNodeContents(el);
    const right = range.getBoundingClientRect().right;
    assertEquals(right <= 320, true, `${el.textContent?.trim()}: ${right}`);
  }
});
