// The «Новое занятие» screen connected through bind, on the real screen
// markup of static/index.html with the real catalog: the prepared view, the
// choice of the client, the clash warning, the field checks and the write.
import { connect } from "../bind/bind.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import { client, DAY, HOUR, journal, MINUTE, ms, must, uuid } from "../domain/fixture_test.ts";
import { wallOf } from "../domain/hlc.brand.ts";
import { deviceId, eventId, lessonId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { until } from "../testing/dom.ts";
import { pageElement } from "../testing/page.ts";
import { catalogOf } from "./i18n.ts";
import { lessonNewScreen } from "./lesson_new.ts";
import { serial } from "./serial.ts";
import { sketchSubmits } from "./sketch.ts";
import { type JournalStore, memoryStore } from "./store.ts";

// 2026-12-15 10:07 in Moscow.
const NOW = Date.UTC(2026, 11, 15, 7, 7);
const DEVICE = must(deviceId(uuid(8003)));
const catalog = catalogOf(ru);

function word(key: string): string {
  const text = catalog.get(key);
  if (text === undefined) {
    throw new Error(`no catalog key ${key}`);
  }
  return text;
}

type Options = { readonly now?: number; readonly timeZone?: string };

async function mount(root: HTMLElement, store: JournalStore, options: Options = {}) {
  const section = pageElement("lesson-new");
  root.append(section);
  let now = options.now ?? NOW;
  let isOpen = false;
  let events = 0;
  let lessons = 0;
  const log: string[] = [];
  const screen = lessonNewScreen({
    store,
    writes: serial(),
    resetForms: () => {
      for (const form of section.querySelectorAll("form")) {
        form.reset();
      }
    },
    now: () => ms(now),
    newEventId: () => {
      events += 1;
      return must(eventId(uuid(50_000 + events)));
    },
    device: DEVICE,
    newLessonId: () => {
      lessons += 1;
      return must(lessonId(uuid(7000 + lessons)));
    },
    locale: "ru",
    timeZone: options.timeZone ?? "Europe/Moscow",
    isOpen: () => isOpen,
    openAbove: () => {
      log.push(`above ${select(root).selectedOptions[0]?.textContent ?? ""}`);
    },
    openScreen: () => {
      // The view is ready by the time the screen shows.
      log.push(`open ${field(root, "date").value} ${field(root, "time").value}`);
    },
    onSaved: () => {
      log.push("saved");
      return Promise.resolve();
    },
    goBack: () => log.push("back"),
    show: (view) => ui.render({ lessonNew: view }),
  });
  const ui = connect(root, {
    catalog,
    actions: { ...screen.actions, back: () => undefined },
    submits: { ...sketchSubmits, ...screen.submits },
  });
  await screen.prepare();
  return {
    log: () => log,
    openFor: (c: number) => screen.openFor(client(c)),
    setNow: (t: number) => {
      now = t;
    },
    setOpen: (open: boolean) => {
      isOpen = open;
    },
    // A tap on its item while the screen is shown: nothing happens.
    tapShown: async () => {
      await screen.actions["newLesson"]?.({
        args: {},
        key: undefined,
        event: new Event("click"),
        element: document.createElement("button"),
      });
    },
    // A tap on «+»: the action needs nothing of the button.
    open: async () => {
      const seen = log.length;
      const button = document.createElement("button");
      await screen.actions["newLesson"]?.({
        args: {},
        key: undefined,
        event: new Event("click"),
        element: button,
      });
      assertEquals(log.length, seen + 1, "the screen is opened once");
    },
  };
}

function field(root: HTMLElement, name: string): HTMLInputElement {
  const el = root.querySelector(`#lesson-new [name="${name}"]`);
  if (!(el instanceof HTMLInputElement)) {
    throw new Error(`no field ${name}`);
  }
  return el;
}

function type(root: HTMLElement, name: string, value: string): void {
  const el = field(root, name);
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function select(root: HTMLElement): HTMLSelectElement {
  const el = root.querySelector('#lesson-new [name="client"]');
  if (!(el instanceof HTMLSelectElement)) {
    throw new Error("no client select");
  }
  return el;
}

// The «Состоялось» switch of the form.
function held(root: HTMLElement): HTMLInputElement {
  return field(root, "held");
}

// Live: the switch can be turned (the master may mark the lesson held).
function canHold(root: HTMLElement): boolean {
  return !held(root).hasAttribute("disabled");
}

// The master turns the switch: a tap sets `checked`, then the form hears it.
function setHeld(root: HTMLElement, on: boolean): void {
  const el = held(root);
  el.checked = on;
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

// The options' words, the first one included.
function options(root: HTMLElement): string[] {
  return [...select(root).options].map((o) => o.textContent ?? "");
}

// The groups of the client list, in order, with their options.
function groups(
  root: HTMLElement,
): { readonly label: string; readonly aliases: string[]; readonly hidden: boolean }[] {
  return [...select(root).querySelectorAll("optgroup")].map((g) => ({
    label: g.getAttribute("label") ?? "",
    aliases: [...g.querySelectorAll("option")].map((o) => o.textContent ?? ""),
    hidden: g.hasAttribute("hidden"),
  }));
}

// The clients on offer, without the first option.
function aliases(root: HTMLElement): string[] {
  return options(root).slice(1);
}

function picked(root: HTMLElement): string {
  return select(root).selectedOptions[0]?.textContent ?? "";
}

// The master picks in the native list: the value changes, then the events.
function pick(root: HTMLElement, alias: string): void {
  const option = [...select(root).options].find((o) => o.textContent === alias);
  if (option === undefined) {
    throw new Error(`no client ${alias}`);
  }
  select(root).value = option.value;
  for (const name of ["input", "change"]) {
    select(root).dispatchEvent(new Event(name, { bubbles: true }));
  }
}

// The line with this catalog text, by its key; shown when nothing hides it.
function shown(root: HTMLElement, key: string): boolean {
  const el = root.querySelector(`#lesson-new [data-t="${key}"]`);
  if (el === null) {
    throw new Error(`no line ${key}`);
  }
  return el.closest("[hidden]") === null;
}

function save(root: HTMLElement): void {
  const button = root.querySelector('#lesson-new button[type="submit"]');
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error("no «Сохранить»");
  }
  button.click();
}

// Seven clients, created in order: the last one is the most recent.
function seven() {
  const j = journal();
  const names = ["Лев", "Лань", "Удав", "Лиса", "Дельфин", "Сова", "Кит Ёж"];
  names.forEach((alias, i) => {
    j.client(i + 1, alias);
  });
  return j;
}

async function lastEvent(store: JournalStore): Promise<JournalEvent> {
  const last = (await store.all()).at(-1);
  if (last === undefined) {
    throw new Error("the journal is empty");
  }
  return last;
}

test("lesson new: opens on today, the next free half hour, 60 minutes, nobody picked", async (root) => {
  const screen = await mount(root, memoryStore(seven().events), { now: NOW - DAY });
  screen.setNow(NOW);
  await screen.open();
  assertEquals(screen.log(), ["open 2026-12-15 10:30"], "prepared before it shows");
  assertEquals(field(root, "date").value, "2026-12-15");
  assertEquals(field(root, "time").value, "10:30");
  assertEquals(field(root, "duration").value, "60");
  assertEquals(picked(root), word("lessonNew.pick"));
  assertEquals(select(root).value, "", "nobody");
  assertEquals(shown(root, "lessonNew.clash"), false, "no clash at a free time");
});

test("lesson new: the start steps over the lessons booked, into the next day too", async (root) => {
  const j = seven();
  // 23:30 in Moscow on; the next half hour free for an hour is 00:30.
  const evening = Date.UTC(2026, 11, 15, 20, 10);
  j.lesson(1, 1, Date.UTC(2026, 11, 15, 20, 30));
  await mount(root, memoryStore(j.events), { now: evening });
  assertEquals(field(root, "date").value, "2026-12-16");
  assertEquals(field(root, "time").value, "00:30");
});

test("lesson new: five recent clients, then the rest by the alphabet", async (root) => {
  const j = journal();
  // Created in this order; a lesson makes the first one the most recent.
  const names = ["Лев", "жираф", "Удав", "Ёж", "Зубр", "Енот", "Кит", "Сова", "Аист", "Бобр"];
  names.forEach((alias, i) => {
    j.client(i + 1, alias);
  });
  j.lesson(1, 1, NOW + DAY);
  await mount(root, memoryStore(j.events));
  // ё counts as е, a small letter as a capital one.
  assertEquals(options(root), [
    word("lessonNew.pick"),
    ...["Лев", "Бобр", "Аист", "Сова", "Кит"],
    ...["Ёж", "Енот", "жираф", "Зубр", "Удав"],
  ]);
});

test("lesson new: the client list names the recent five and the rest", async (root) => {
  await mount(root, memoryStore(seven().events));
  assertEquals(options(root)[0], word("lessonNew.pick"), "the prompt stays first, outside");
  assertEquals(groups(root), [
    {
      label: word("lessonNew.group.recent"),
      aliases: ["Кит Ёж", "Сова", "Дельфин", "Лиса", "Удав"],
      hidden: false,
    },
    {
      label: word("lessonNew.group.rest"),
      aliases: ["Лань", "Лев"],
      hidden: false,
    },
  ]);
});

test("lesson new: with everyone recent the rest group is hidden", async (root) => {
  const j = journal();
  j.client(1, "Аист");
  j.client(2, "Бобр");
  j.client(3, "Волк");
  await mount(root, memoryStore(j.events));
  assertEquals(groups(root), [
    {
      label: word("lessonNew.group.recent"),
      aliases: ["Волк", "Бобр", "Аист"],
      hidden: false,
    },
    { label: word("lessonNew.group.rest"), aliases: [], hidden: true },
  ]);
});

test("lesson new: five clients or fewer are all recent", async (root) => {
  const j = journal();
  j.client(1, "Аист");
  j.client(2, "Бобр");
  await mount(root, memoryStore(j.events));
  assertEquals(aliases(root), ["Бобр", "Аист"]);
});

test("lesson new: a saved lesson is written whole, the panel refreshed, then a step back", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "date", "2026-12-17");
  type(root, "time", "18:15");
  type(root, "duration", "90");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  assertEquals(screen.log(), ["saved", "back"]);
  const e = await lastEvent(store);
  assertEquals(
    { type: e.type, data: e.data, dev: e.dev, seq: e.seq, at: wallOf(e.at) },
    {
      type: "lesson.created",
      data: {
        id: uuid(7001),
        client_id: client(6),
        starts_at: Date.UTC(2026, 11, 17, 15, 15),
        duration: 90,
        note: "",
      },
      dev: DEVICE,
      seq: 1,
      at: NOW,
    },
  );
  assertEquals(decodeEvent(e), { ok: true, value: e }, "the codec reads it back");
  assertEquals((await store.all()).length, 8, "one event");
});

test("lesson new: «Состоялось» writes the lesson and its mark as one record", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "date", "2026-12-15");
  type(root, "time", "09:00");
  setHeld(root, true);
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const written = (await store.all()).slice(7);
  assertEquals(
    written.map((e) => ({ type: e.type, data: e.data, seq: e.seq })),
    [
      {
        type: "lesson.created",
        data: {
          id: must(lessonId(uuid(7001))),
          client_id: client(6),
          starts_at: Date.UTC(2026, 11, 15, 6, 0),
          duration: 60,
          note: "",
        },
        seq: 1,
      },
      {
        type: "lesson.completed",
        data: { lesson_id: must(lessonId(uuid(7001))), occurred_at: NOW },
        seq: 2,
      },
    ],
    "the lesson, then its mark",
  );
});

test("lesson new: «Состоялось» is live within half an hour of the start", async (root) => {
  const screen = await mount(root, memoryStore(seven().events));
  await screen.open();
  assertEquals(field(root, "time").value, "10:30", "23 minutes on");
  assertEquals(canHold(root), true, "the nearest half hour");
  assertEquals(shown(root, "lessonNew.heldLater"), false, "no hint");
  type(root, "time", "10:37");
  assertEquals(canHold(root), true, "exactly half an hour on");
  type(root, "time", "10:38");
  assertEquals(canHold(root), false, "a minute over");
  assertEquals(shown(root, "lessonNew.heldLater"), true, "the hint is there");
  type(root, "time", "09:00");
  assertEquals(canHold(root), true, "the past can be marked");
  assertEquals(shown(root, "lessonNew.heldLater"), false, "the hint is gone");
});

test("lesson new: «Состоялось» is dead for another day", async (root) => {
  await mount(root, memoryStore(seven().events));
  type(root, "date", "2026-12-16");
  assertEquals(canHold(root), false);
  assertEquals(shown(root, "lessonNew.heldLater"), true);
});

test("lesson new: turned on, then the time moved past the half hour: the lesson alone is written", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "time", "09:00");
  setHeld(root, true);
  type(root, "time", "18:00");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const written = (await store.all()).slice(7);
  assertEquals(
    written.map((e) => e.type),
    ["lesson.created"],
    "no mark ahead of time",
  );
});

test("lesson new: every opening turns the switch off again", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "time", "09:00");
  setHeld(root, true);
  assertEquals(held(root).checked, true);
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  await screen.open();
  assertEquals(held(root).checked, false);
});

test("lesson new: the switch off writes the lesson alone", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "time", "09:00");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const written = (await store.all()).slice(7);
  assertEquals(
    written.map((e) => e.type),
    ["lesson.created"],
  );
});

test("lesson new: the switch on and the clock moved back: the lesson alone is written", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  await screen.open();
  pick(root, "Сова");
  assertEquals(canHold(root), true, "the offered 10:30 is within the half hour");
  setHeld(root, true);
  screen.setNow(NOW - HOUR);
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const written = (await store.all()).slice(7);
  assertEquals(
    written.map((e) => e.type),
    ["lesson.created"],
    "the clock says it is still ahead",
  );
});

test("lesson new: a client alone is enough to book the default time", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  await screen.open();
  pick(root, "Кит Ёж");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const e = await lastEvent(store);
  assertEquals(e.type === "lesson.created" ? [e.data.starts_at, e.data.duration] : null, [
    Date.UTC(2026, 11, 15, 7, 30),
    60,
  ]);
});

test("lesson new: without a client nothing is saved and the select says so", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  type(root, "duration", "");
  save(root);
  await until(() => select(root).validationMessage !== "", "the message");
  assertEquals(select(root).validationMessage, word("lessonNew.error.client"));
  assertEquals(
    field(root, "duration").validationMessage,
    word("lessonNew.error.duration"),
    "the other fields are named at once",
  );
  assertEquals((await store.all()).length, 7, "nothing written");
  assertEquals(screen.log(), []);
  type(root, "duration", "60");
  pick(root, "Сова");
  assertEquals(select(root).validationMessage, "", "gone once a client is picked");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
});

test("lesson new: the picked client survives the clash check and a refused save", async (root) => {
  const j = seven();
  j.lesson(1, 1, NOW + HOUR);
  await mount(root, memoryStore(j.events));
  pick(root, "Удав");
  type(root, "time", "11:00");
  assertEquals(shown(root, "lessonNew.clash"), true, "drawn again");
  assertEquals(picked(root), "Удав");
  type(root, "date", "");
  save(root);
  await until(() => field(root, "date").validationMessage !== "", "the message");
  assertEquals(picked(root), "Удав");
});

test("lesson new: an empty date and an empty time are named each", async (root) => {
  const store = memoryStore(seven().events);
  await mount(root, store);
  pick(root, "Сова");
  type(root, "date", "");
  save(root);
  await until(() => field(root, "date").validationMessage !== "", "the date message");
  assertEquals(field(root, "date").validationMessage, word("lessonNew.error.date"));
  assertEquals(field(root, "time").validationMessage, "");
  type(root, "date", "2026-12-17");
  type(root, "time", "");
  save(root);
  await until(() => field(root, "time").validationMessage !== "", "the time message");
  assertEquals(field(root, "time").validationMessage, word("lessonNew.error.time"));
  assertEquals(field(root, "date").validationMessage, "");
  assertEquals((await store.all()).length, 7, "nothing written");
});

test("lesson new: the duration is a whole number of minutes, a day at most", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  const duration = field(root, "duration");
  assertEquals(duration.type, "text", "a text field with a digit keyboard");
  assertEquals(duration.getAttribute("inputmode"), "numeric");
  assertEquals(duration.getAttribute("enterkeyhint"), "done");
  assertEquals(duration.getAttribute("autocomplete"), "off");
  for (const bad of ["", "0", "-30", "45.5", "0x3C", "6e1", "60.0", "1441"]) {
    type(root, "duration", bad);
    save(root);
    await until(() => field(root, "duration").validationMessage !== "", `the message at "${bad}"`);
    assertEquals(field(root, "duration").validationMessage, word("lessonNew.error.duration"));
  }
  assertEquals((await store.all()).length, 7, "nothing written");
  type(root, "duration", " 45 ");
  save(root);
  await until(() => screen.log().includes("back"), "the save of 45 minutes");
  const e = await lastEvent(store);
  assertEquals(e.type === "lesson.created" ? e.data.duration : null, 45);
});

test("lesson new: the clash warning follows the date, the time and the duration", async (root) => {
  const j = seven();
  // 18:00–19:00 in Moscow on the 17th.
  j.lesson(1, 1, Date.UTC(2026, 11, 17, 15, 0));
  await mount(root, memoryStore(j.events));
  type(root, "time", "18:30");
  assertEquals(shown(root, "lessonNew.clash"), false, "another day");
  type(root, "date", "2026-12-17");
  assertEquals(shown(root, "lessonNew.clash"), true, "the date alone brings it");
  type(root, "time", "17:00");
  assertEquals(shown(root, "lessonNew.clash"), false, "ends touch");
  type(root, "duration", "61");
  assertEquals(shown(root, "lessonNew.clash"), true, "a minute over");
  type(root, "duration", "");
  assertEquals(shown(root, "lessonNew.clash"), false, "no duration, nothing to compare");
  type(root, "duration", "60");
  type(root, "time", "19:00");
  assertEquals(shown(root, "lessonNew.clash"), false, "right after it");
});

test("lesson new: a clash does not stop the save", async (root) => {
  const j = seven();
  j.lesson(1, 1, NOW + HOUR);
  const store = memoryStore(j.events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "time", "11:00");
  assertEquals(shown(root, "lessonNew.clash"), true);
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const e = await lastEvent(store);
  assertEquals(e.type === "lesson.created" ? e.data.starts_at : null, NOW + 53 * MINUTE);
});

test("lesson new: a time the clocks skip is refused at the time field", async (root) => {
  const store = memoryStore(seven().events);
  await mount(root, store, { now: Date.UTC(2026, 2, 28, 9, 0), timeZone: "Europe/Berlin" });
  pick(root, "Сова");
  type(root, "date", "2026-03-29");
  type(root, "time", "02:30");
  save(root);
  await until(() => field(root, "time").validationMessage !== "", "the message");
  assertEquals(field(root, "time").validationMessage, word("lessonNew.error.skipped"));
  assertEquals((await store.all()).length, 7, "nothing written");
});

test("lesson new: in a repeated hour a typed time is the earlier one", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store, {
    now: Date.UTC(2026, 9, 24, 9, 0),
    timeZone: "Europe/Berlin",
  });
  pick(root, "Сова");
  type(root, "date", "2026-10-25");
  type(root, "time", "02:30");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const e = await lastEvent(store);
  assertEquals(e.type === "lesson.created" ? e.data.starts_at : null, Date.UTC(2026, 9, 25, 0, 30));
});

test("lesson new: in a repeated hour the default time stays the one offered", async (root) => {
  const store = memoryStore(seven().events);
  // 02:40 the first time: the next half hour is 02:00 the second time.
  const screen = await mount(root, store, {
    now: Date.UTC(2026, 9, 25, 0, 40),
    timeZone: "Europe/Berlin",
  });
  assertEquals(field(root, "time").value, "02:00");
  pick(root, "Сова");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  const e = await lastEvent(store);
  assertEquals(e.type === "lesson.created" ? e.data.starts_at : null, Date.UTC(2026, 9, 25, 1, 0));
});

test("lesson new: every opening starts afresh, with the lessons booked since", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "date", "2026-12-20");
  type(root, "time", "09:15");
  type(root, "duration", "45");
  await screen.open();
  assertEquals(select(root).value, "", "client");
  assertEquals(field(root, "date").value, "2026-12-15");
  assertEquals(field(root, "time").value, "10:30");
  assertEquals(field(root, "duration").value, "60");
  // Booked at 10:30; opened again a quarter later, the hour after it is free.
  pick(root, "Сова");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  assertEquals(select(root).value, "", "a saved form keeps no client");
  screen.setNow(NOW + 15 * MINUTE);
  await screen.open();
  assertEquals(field(root, "time").value, "11:30");
  assertEquals(aliases(root)[0], "Сова", "and is the most recent");
});

test("lesson new: opening again takes the reproaches away", async (root) => {
  const screen = await mount(root, memoryStore(seven().events));
  type(root, "date", "");
  save(root);
  await until(() => select(root).validationMessage !== "", "the messages");
  await screen.open();
  assertEquals(select(root).validationMessage, "");
  assertEquals(field(root, "date").validationMessage, "");
});

test("lesson new: without clients the screen says where to add one", async (root) => {
  await mount(root, memoryStore());
  assertEquals(options(root), [word("lessonNew.pick")]);
  assertEquals(
    groups(root).map((g) => g.hidden),
    [true, true],
    "both empty groups are hidden",
  );
  assertEquals(shown(root, "lessonNew.noClients"), true);
});

test("lesson new: with clients there is no such note", async (root) => {
  await mount(root, memoryStore(seven().events));
  assertEquals(shown(root, "lessonNew.noClients"), false);
});

test("lesson new: opened from a client card, that client is picked; the bar's opening picks nobody", async (root) => {
  const screen = await mount(root, memoryStore(seven().events));
  await screen.openFor(3);
  assertEquals(screen.log(), ["above Удав"], "picked before the screen shows");
  assertEquals(picked(root), "Удав");
  pick(root, "Лев");
  type(root, "time", "12:00");
  assertEquals(picked(root), "Лев", "the master's choice stays");
  await screen.openFor(5);
  assertEquals(picked(root), "Дельфин", "another card, another client");
  await screen.openFor(1);
  assertEquals(picked(root), "Лев", "a client of the rest group too");
  await screen.open();
  assertEquals(select(root).value, "", "nobody");
  await screen.openFor(5);
  assertEquals(picked(root), "Дельфин", "the same client again");
});

test("lesson new: a tap of its item while it is shown keeps what was typed", async (root) => {
  const screen = await mount(root, memoryStore(seven().events));
  await screen.open();
  screen.setOpen(true);
  type(root, "duration", "45");
  const seen = screen.log().length;
  await screen.tapShown();
  assertEquals(field(root, "duration").value, "45");
  assertEquals(screen.log().length, seen, "not opened again");
});

test("lesson new: one client is already a recent group", async (root) => {
  const j = journal();
  j.client(1, "Аист");
  await mount(root, memoryStore(j.events));
  assertEquals(groups(root), [
    { label: word("lessonNew.group.recent"), aliases: ["Аист"], hidden: false },
    { label: word("lessonNew.group.rest"), aliases: [], hidden: true },
  ]);
});

for (const [text, minutes] of [
  ["1", 1],
  ["1440", 1440],
] as const) {
  test(`lesson new: the duration «${text}» is saved`, async (root) => {
    const store = memoryStore(seven().events);
    const screen = await mount(root, store);
    pick(root, "Сова");
    type(root, "duration", text);
    save(root);
    await until(() => screen.log().includes("back"), `the save of «${text}»`);
    const e = await lastEvent(store);
    assertEquals(e.type === "lesson.created" ? e.data.duration : null, minutes);
  });
}

test("lesson new: an offered start exactly half an hour on is live", async (root) => {
  const screen = await mount(root, memoryStore(seven().events), { now: NOW - 7 * MINUTE });
  await screen.open();
  assertEquals(field(root, "time").value, "10:30", "10:00, the next half hour");
  assertEquals(canHold(root), true);
});

test("lesson new: a busy half hour pushes the offered start beyond, the switch is dead", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  await screen.open();
  pick(root, "Сова");
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  screen.setNow(NOW + 15 * MINUTE);
  await screen.open();
  assertEquals(field(root, "time").value, "11:30");
  assertEquals(canHold(root), false, "68 minutes on");
  assertEquals(shown(root, "lessonNew.heldLater"), true);
});

test("lesson new: no time, the switch is dead", async (root) => {
  await mount(root, memoryStore(seven().events));
  type(root, "time", "");
  assertEquals(canHold(root), false);
  assertEquals(shown(root, "lessonNew.heldLater"), true);
});

test("lesson new: saved exactly half an hour ahead, the mark is written", async (root) => {
  const store = memoryStore(seven().events);
  const screen = await mount(root, store);
  pick(root, "Сова");
  type(root, "time", "10:37");
  setHeld(root, true);
  save(root);
  await until(() => screen.log().includes("back"), "the save");
  assertEquals(
    (await store.all()).slice(7).map((e) => e.type),
    ["lesson.created", "lesson.completed"],
  );
});
