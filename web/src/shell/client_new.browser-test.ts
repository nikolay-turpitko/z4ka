// The «Новый клиент» screen connected through bind: the field checks, the
// counters and the journal write, on the real screen markup of
// static/index.html with the real catalog and the page's actions.
import { connect } from "../bind/bind.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import { DAY, ms, must, T0, uuid } from "../domain/fixture_test.ts";
import { clientId, deviceId, eventId } from "../domain/ids.brand.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { until } from "../testing/dom.ts";
import { pageElement } from "../testing/page.ts";
import { clientNewScreen } from "./client_new.ts";
import { catalogOf } from "./i18n.ts";
import { serial } from "./serial.ts";
import { sketchSubmits } from "./sketch.ts";
import { type JournalStore, memoryStore } from "./store.ts";

const NOW = T0 + 10 * DAY;
const DEVICE = must(deviceId(uuid(8003)));
const CLIENT = must(clientId(uuid(7001)));
const catalog = catalogOf(ru);

function word(key: string): string {
  const text = catalog.get(key);
  if (text === undefined) {
    throw new Error(`no catalog key ${key}`);
  }
  return text;
}

async function mount(root: HTMLElement, store: JournalStore) {
  root.append(pageElement("client-new"));
  let n = 0;
  let saved = 0;
  let back = 0;
  const log: string[] = [];
  const screen = clientNewScreen({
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
    newClientId: () => CLIENT,
    onSaved: () => {
      saved += 1;
      log.push("saved");
      return Promise.resolve();
    },
    goBack: () => {
      back += 1;
      log.push("back");
    },
    show: (view) => ui.render({ clientNew: view }),
  });
  const ui = connect(root, {
    catalog,
    actions: { ...screen.actions, back: () => undefined },
    submits: { ...sketchSubmits, ...screen.submits },
  });
  ui.render({ clientNew: screen.initial });
  return {
    screen,
    saved: () => saved,
    back: () => back,
    log: () => log,
  };
}

function field(root: HTMLElement, name: string): HTMLInputElement | HTMLTextAreaElement {
  const el = root.querySelector(`#client-new [name="${name}"]`);
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    return el;
  }
  throw new Error(`no field ${name}`);
}

function form(root: HTMLElement): HTMLFormElement {
  const el = root.querySelector("#client-new form");
  if (!(el instanceof HTMLFormElement)) {
    throw new Error("no form");
  }
  return el;
}

// A master's typing: the field takes the value, then the input event bubbles.
function type(root: HTMLElement, name: string, value: string): void {
  const el = field(root, name);
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

// The counter of a field is found by its place in the field's box, not by
// the attributes under test: a swapped data-show must fail the test.
function counter(root: HTMLElement, name: string): HTMLElement {
  const el = field(root, name).closest(".field")?.querySelector("output");
  if (!(el instanceof HTMLElement)) {
    throw new Error(`no counter at ${name}`);
  }
  return el;
}

function shown(el: Element): boolean {
  return el.closest("[hidden]") === null;
}

function counterText(root: HTMLElement, name: string): string {
  return counter(root, name).textContent ?? "";
}

test("client new: a valid client is written and the screen goes back", async (root) => {
  const store = memoryStore();
  const screen = await mount(root, store);
  type(root, "alias", "Мудрая сова");
  type(root, "notes", "через Марину");
  form(root).requestSubmit();
  await until(() => screen.saved() === 1, "the save");
  const last = (await store.all()).at(-1);
  assertEquals(
    last === undefined
      ? null
      : { type: last.type, data: last.data, dev: last.dev, seq: last.seq, at: last.at },
    {
      type: "client.created",
      data: { id: CLIENT, alias: "Мудрая сова", notes: "через Марину" },
      dev: DEVICE,
      seq: 1,
      at: NOW * 1024,
    },
  );
  assertEquals(decodeEvent(last), { ok: true, value: last }, "the codec reads it back");
  assertEquals(screen.saved(), 1, "onSaved once");
  assertEquals(screen.back(), 1, "goBack once");
  assertEquals(screen.log(), ["saved", "back"], "the panel is refreshed before the step back");
  assertEquals(field(root, "alias").value, "", "alias empty");
  assertEquals(field(root, "notes").value, "", "notes empty");
});

test("client new: a blank alias stays in the field with its message", async (root) => {
  const store = memoryStore();
  const screen = await mount(root, store);
  type(root, "alias", "   ");
  form(root).requestSubmit();
  await until(() => field(root, "alias").validationMessage !== "", "the message");
  assertEquals(field(root, "alias").validationMessage, word("clientNew.error.empty"));
  assertEquals((await store.all()).length, 0, "nothing written");
  assertEquals(screen.back(), 0, "no step back");
});

test("client new: a long alias and long notes both report their limit", async (root) => {
  const store = memoryStore();
  await mount(root, store);
  type(root, "alias", "а".repeat(65));
  type(root, "notes", "б".repeat(2001));
  form(root).requestSubmit();
  await until(() => field(root, "notes").validationMessage !== "", "the messages");
  assertEquals(field(root, "alias").validationMessage, word("clientNew.error.aliasTooLong"));
  assertEquals(field(root, "notes").validationMessage, word("clientNew.error.notesTooLong"));
  assertEquals((await store.all()).length, 0, "nothing written");
});

test("client new: a control character in the alias is named as such", async (root) => {
  const store = memoryStore();
  await mount(root, store);
  type(root, "alias", "Лев\u0007");
  form(root).requestSubmit();
  await until(() => field(root, "alias").validationMessage !== "", "the message");
  assertEquals(field(root, "alias").validationMessage, word("clientNew.error.control"));
});

test("client new: the text is written as typed, spaces included", async (root) => {
  const store = memoryStore();
  await mount(root, store);
  type(root, "alias", " Лев ");
  form(root).requestSubmit();
  await until(() => field(root, "alias").value === "", "the save");
  const last = (await store.all()).at(-1);
  assertEquals(
    last !== undefined && last.type === "client.created" ? last.data.alias : null,
    " Лев ",
  );
});

test("client new: the alias counter shows up near the limit and red past it", async (root) => {
  const store = memoryStore();
  const screen = await mount(root, store);
  type(root, "alias", "а".repeat(57));
  assertEquals(shown(counter(root, "alias")), false, "hidden at 57");
  type(root, "alias", "а".repeat(58));
  assertEquals(shown(counter(root, "alias")), true, "shown at 58");
  assertEquals(counterText(root, "alias"), "58 / 64");
  type(root, "alias", "а".repeat(65));
  assertEquals(shown(counter(root, "alias")), true, "shown past the limit");
  assertEquals(counter(root, "alias").classList.contains("error-text"), true, "red past it");
  type(root, "alias", "а".repeat(64));
  assertEquals(counterText(root, "alias"), "64 / 64");
  assertEquals(
    counter(root, "alias").classList.contains("error-text"),
    false,
    "not red at the limit",
  );
  type(root, "alias", "Мудрая сова");
  form(root).requestSubmit();
  await until(() => screen.saved() === 1, "the save");
  assertEquals(shown(counter(root, "alias")), false, "hidden again after saving");
});

test("client new: long notes alone are refused, the alias being good", async (root) => {
  const store = memoryStore();
  const screen = await mount(root, store);
  type(root, "alias", "Лев");
  type(root, "notes", "б".repeat(2001));
  form(root).requestSubmit();
  await until(() => field(root, "notes").validationMessage !== "", "the message");
  assertEquals(field(root, "notes").validationMessage, word("clientNew.error.notesTooLong"));
  assertEquals(field(root, "alias").validationMessage, "", "no message at the alias");
  assertEquals((await store.all()).length, 0, "nothing written");
  assertEquals(screen.back(), 0, "no step back");
});

test("client new: the notes are written as typed, spaces and lines included", async (root) => {
  const store = memoryStore();
  const screen = await mount(root, store);
  type(root, "alias", "Лев");
  type(root, "notes", " через Марину\n\n");
  form(root).requestSubmit();
  await until(() => screen.saved() === 1, "the save");
  const last = (await store.all()).at(-1);
  assertEquals(
    last !== undefined && last.type === "client.created" ? last.data.notes : null,
    " через Марину\n\n",
  );
});

test("client new: each field has its own counter, and a save hides both", async (root) => {
  const screen = await mount(root, memoryStore());
  type(root, "notes", "б".repeat(1799));
  assertEquals(shown(counter(root, "notes")), false, "hidden at 1799");
  type(root, "notes", "б".repeat(1800));
  assertEquals(shown(counter(root, "notes")), true, "shown at 1800");
  assertEquals(counterText(root, "notes"), "1800 / 2000");
  assertEquals(shown(counter(root, "alias")), false, "the alias counter is not touched");
  type(root, "alias", "а".repeat(64));
  assertEquals(counterText(root, "alias"), "64 / 64");
  assertEquals(shown(counter(root, "notes")), true, "typing the alias keeps the notes counter");
  form(root).requestSubmit();
  await until(() => screen.saved() === 1, "the save");
  assertEquals(shown(counter(root, "alias")), false, "alias counter hidden after the save");
  assertEquals(shown(counter(root, "notes")), false, "notes counter hidden after the save");
  type(root, "alias", "Л");
  assertEquals(shown(counter(root, "notes")), false, "the saved notes are forgotten");
});

test("client new: the check in the top row saves the form", async (root) => {
  const screen = await mount(root, memoryStore());
  type(root, "alias", "Лена");
  const button = root.querySelector<HTMLButtonElement>(
    '#client-new .screen-bar button[type="submit"]',
  );
  if (button === null) {
    throw new Error("no check in the top row");
  }
  button.click();
  await until(() => screen.saved() === 1, "the save");
});

test("client new: a form left and put back by the page loses its counters too", async (root) => {
  const { screen } = await mount(root, memoryStore());
  type(root, "alias", "а".repeat(64));
  assertEquals(shown(counter(root, "alias")), true);
  form(root).reset();
  screen.reset();
  assertEquals(field(root, "alias").value, "");
  assertEquals(shown(counter(root, "alias")), false);
});
