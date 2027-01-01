// The «Расписание» screen connected through bind, on the real screen markup of
// static/index.html with the real catalog: the days from the journal and the
// «Состоялось» action of a lesson.
import { connect } from "../bind/bind.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import { journal, lesson, ms, must, uuid } from "../domain/fixture_test.ts";
import { deviceId, eventId } from "../domain/ids.brand.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { tick, until } from "../testing/dom.ts";
import { pageElement } from "../testing/page.ts";
import { catalogOf } from "./i18n.ts";
import { scheduleScreen } from "./schedule.ts";
import { serial } from "./serial.ts";
import { sketchSubmits } from "./sketch.ts";
import { type JournalStore, memoryStore } from "./store.ts";

// 2026-12-15 10:07 in Moscow.
const NOW = Date.UTC(2026, 11, 15, 7, 7);
const DEVICE = must(deviceId(uuid(8003)));

// Written not in the order of time: the lion today at 18:00, the owl today at
// 10:00, the doe on the 17th at 10:00.
function seed() {
  const j = journal();
  j.client(1, "Сова");
  j.client(2, "Лев");
  j.client(3, "Лань");
  j.lesson(1, 2, Date.UTC(2026, 11, 15, 15, 0));
  j.lesson(2, 1, Date.UTC(2026, 11, 15, 7, 0));
  j.lesson(3, 3, Date.UTC(2026, 11, 17, 7, 0));
  return j;
}

// How many times the screen said a mark was taken off, since the last mount.
let unmarked = 0;

async function mount(root: HTMLElement, store: JournalStore) {
  unmarked = 0;
  root.append(pageElement("schedule"));
  let n = 0;
  // The last event of the journal at each onHeld call.
  const held: (string | undefined)[] = [];
  const screen = scheduleScreen({
    store,
    writes: serial(),
    now: () => ms(NOW),
    newEventId: () => {
      n += 1;
      return must(eventId(uuid(50_000 + n)));
    },
    device: DEVICE,
    locale: "ru",
    timeZone: "Europe/Moscow",
    onUnmarked: () => {
      unmarked += 1;
    },
    onHeld: async () => {
      held.push((await store.all()).at(-1)?.type);
    },
    show: (view) => ui.render({ schedule: view }),
    reset: (el) => ui.reset(el),
  });
  const ui = connect(root, {
    catalog: catalogOf(ru),
    actions: { ...screen.actions, newLesson: () => undefined },
    submits: sketchSubmits,
  });
  await screen.refresh();
  return { screen, held };
}

function shown(el: Element | null): boolean {
  return el !== null && !el.closest("[hidden]");
}

// The text a master sees: hidden parts left out, spaces squeezed.
function text(el: Element): string {
  const copy = document.importNode(el, true);
  for (const hidden of copy.querySelectorAll("[hidden], template")) {
    hidden.remove();
  }
  return (copy.textContent ?? "").replace(/\s+/g, " ").trim();
}

function days(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-list='schedule.days'] > div")];
}

function heading(day: HTMLElement): string {
  const h2 = day.querySelector("h2");
  return h2 === null ? "" : text(h2);
}

function row(root: HTMLElement, alias: string): HTMLElement {
  for (const li of root.querySelectorAll<HTMLElement>("[data-list=lessons] > li")) {
    if (li.querySelector(".max")?.textContent?.includes(alias)) {
      return li;
    }
  }
  throw new Error(`no row ${alias}`);
}

// The «Состоялось» switch of a row: its checkbox.
function toggle(li: HTMLElement): HTMLInputElement | null {
  return li.querySelector<HTMLInputElement>('label.switch input[type="checkbox"]');
}

// Each day as its heading and the visible lines under it.
function screenOf(root: HTMLElement): (readonly [string, readonly string[]])[] {
  return days(root).map((day) => [
    heading(day),
    [...day.querySelectorAll("p, li")].filter(shown).map((el) => {
      const what = el.querySelector(".max");
      return text(what ?? el);
    }),
  ]);
}

test("schedule: the days and the lessons come from the journal", async (root) => {
  await mount(root, memoryStore(seed().events));
  assertEquals(screenOf(root), [
    ["Сегодня 15 декабря", ["10:00 Сова", "18:00 Лев"]],
    ["Завтра 16 декабря", ["Нет занятий"]],
    ["чт, 17 декабря", ["10:00 Лань"]],
  ]);
  assertEquals(
    ["Сова", "Лев", "Лань"].map((a) => shown(toggle(row(root, a)))),
    [true, false, false],
    "only a lesson about now can be marked",
  );
  assertEquals(
    ["Сова", "Лев", "Лань"].map((a) => toggle(row(root, a))?.checked ?? null),
    [false, false, false],
    "nothing is held yet",
  );
});

test("schedule: the date is small beside «Сегодня» and «Завтра» only", async (root) => {
  await mount(root, memoryStore(seed().events));
  assertEquals(
    days(root).map(
      (d) => d.querySelector("h2 [data-field=date]")?.classList.contains("small-text") ?? null,
    ),
    [true, true, false],
  );
});

test("schedule: «Состоялось» writes lesson.completed and the row says so", async (root) => {
  const store = memoryStore(seed().events);
  const { held } = await mount(root, store);
  toggle(row(root, "Сова"))?.click();
  await until(() => held.length > 0, "onHeld");
  assertEquals(held, ["lesson.completed"], "once, after the write");
  const last = (await store.all()).at(-1);
  assertEquals(
    last === undefined
      ? null
      : { type: last.type, data: last.data, dev: last.dev, seq: last.seq, at: last.at },
    {
      type: "lesson.completed",
      data: { lesson_id: lesson(2), occurred_at: NOW },
      dev: DEVICE,
      seq: 1,
      at: NOW * 1024,
    },
  );
  assertEquals(decodeEvent(last), { ok: true, value: last }, "the codec reads it back");
  assertEquals(toggle(row(root, "Сова"))?.checked, true, "held");
  assertEquals(shown(toggle(row(root, "Сова"))), true, "the switch stays, on");
  assertEquals(shown(toggle(row(root, "Лев"))), false, "the other row is as it was");
  assertEquals(toggle(row(root, "Лев"))?.checked, false, "the other row is as it was");
});

test("schedule: the second of two lessons is marked, not the first", async (root) => {
  const j = seed();
  j.client(4, "Бобр");
  j.lesson(4, 4, Date.UTC(2026, 11, 15, 7, 30));
  const store = memoryStore(j.events);
  const { held } = await mount(root, store);
  assertEquals(shown(toggle(row(root, "Сова"))), true);
  toggle(row(root, "Бобр"))?.click();
  await until(() => held.length > 0, "onHeld");
  assertEquals((await store.all()).at(-1)?.data, { lesson_id: lesson(4), occurred_at: NOW });
  assertEquals(toggle(row(root, "Сова"))?.checked, false, "the first still waits");
});

test("schedule: the switch off voids the mark itself, without a question", async (root) => {
  const store = memoryStore(seed().events);
  const { held } = await mount(root, store);
  toggle(row(root, "Сова"))?.click();
  await until(() => held.length > 0, "onHeld");
  await until(() => toggle(row(root, "Сова"))?.checked === true, "held");
  const mark = (await store.all()).at(-1);
  toggle(row(root, "Сова"))?.click();
  await until(() => held.length === 2, "the void");
  assertEquals(toggle(row(root, "Сова"))?.checked, false, "the switch is off");
  const voided = (await store.all()).at(-1);
  assertEquals(voided?.type, "event.voided");
  assertEquals(voided?.type === "event.voided" ? voided.data : null, {
    event_id: mark?.id,
    reason: "",
  });
  assertEquals(held, ["lesson.completed", "event.voided"], "the other screens told");
  assertEquals(unmarked, 1, "the master is told once, of the void only");
});

test("schedule: a lesson marked elsewhere is not marked twice", async (root) => {
  const j = seed();
  const store = memoryStore(j.events);
  const { held } = await mount(root, store);
  j.completed(2);
  const mark = j.events.at(-1);
  if (mark === undefined) {
    throw new Error("no mark");
  }
  assertEquals((await store.append([mark])).ok, true);
  const before = (await store.all()).length;
  toggle(row(root, "Сова"))?.click();
  await until(() => toggle(row(root, "Сова"))?.checked === true, "the row says held");
  await tick();
  assertEquals((await store.all()).length, before, "nothing written");
  assertEquals(held, [], "nothing to tell the other screens");
});

test("schedule: the day and the time are those of the zone", async (root) => {
  const j = journal();
  j.client(1, "Сова");
  j.lesson(1, 1, Date.UTC(2026, 11, 15, 21, 30));
  await mount(root, memoryStore(j.events));
  assertEquals(screenOf(root), [
    ["Сегодня 15 декабря", ["Нет занятий"]],
    ["Завтра 16 декабря", ["00:30 Сова"]],
  ]);
});

test("schedule: refresh() shows a lesson written since", async (root) => {
  const j = seed();
  const store = memoryStore(j.events);
  const { screen } = await mount(root, store);
  j.lesson(5, 3, Date.UTC(2026, 11, 16, 9, 0));
  const created = j.events.at(-1);
  if (created === undefined) {
    throw new Error("no lesson");
  }
  assertEquals((await store.append([created])).ok, true);
  await screen.refresh();
  assertEquals(screenOf(root)[1], ["Завтра 16 декабря", ["12:00 Лань"]]);
});

test("schedule: the switch follows the journal after a touch, a void elsewhere turns it off", async (root) => {
  const j = seed();
  const store = memoryStore(j.events);
  const { screen, held } = await mount(root, store);
  toggle(row(root, "Сова"))?.click();
  await until(() => held.length > 0, "onHeld");
  assertEquals(toggle(row(root, "Сова"))?.checked, true, "held");
  // The card (or another device) voids the mark; the schedule draws again.
  const mark = (await store.all()).at(-1);
  if (mark === undefined) {
    throw new Error("no mark");
  }
  j.voided(mark.id);
  const voided = j.events.at(-1);
  if (voided === undefined) {
    throw new Error("no void");
  }
  assertEquals((await store.append([voided])).ok, true);
  await screen.refresh();
  assertEquals(toggle(row(root, "Сова"))?.checked, false, "the switch is off, as the journal says");
});

test("schedule: a lesson held at start, switched off, then marked elsewhere shows on", async (root) => {
  const j = seed();
  j.completed(2);
  const store = memoryStore(j.events);
  const { screen, held } = await mount(root, store);
  assertEquals(toggle(row(root, "Сова"))?.checked, true, "held at start");
  toggle(row(root, "Сова"))?.click();
  await until(() => held.length > 0, "onHeld");
  assertEquals(toggle(row(root, "Сова"))?.checked, false, "off");
  j.completed(2);
  const again = j.events.at(-1);
  if (again === undefined) {
    throw new Error("no mark");
  }
  assertEquals((await store.append([again])).ok, true);
  await screen.refresh();
  assertEquals(toggle(row(root, "Сова"))?.checked, true, "on again, as the journal says");
});

test("schedule: the switch is named «Состоялось» for the screen reader", async (root) => {
  await mount(root, memoryStore(seed().events));
  assertEquals(toggle(row(root, "Сова"))?.getAttribute("aria-label"), "Состоялось");
});
