// The settings screen connected through bind: the theme and size choices on the
// real settings markup of static/index.html, with the real catalog and the
// page's actions. root plays the part of <body>, where the theme class lives,
// and of <html>, where the size class lives.
import { connect } from "../bind/bind.ts";
import { journal } from "../domain/fixture_test.ts";
import { type DeviceId, deviceId } from "../domain/ids.brand.ts";
import ru from "../i18n/ru.json" with { type: "json" };
import { assert, assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { pageElement } from "../testing/page.ts";
import { eraseBase, openBase, writeExample } from "./base.ts";
import { colorControl } from "./color.ts";
import { densityControl } from "./density.ts";
import { catalogOf } from "./i18n.ts";
import { deleteJournal } from "./journal_db.ts";
import type { StorageGuard } from "./persist.ts";
import { settingsView } from "./settings.ts";
import { sizeControl } from "./size.ts";
import { type DarkQuery, markThemeChoice, themeControl } from "./theme.ts";

// A dark device that never changes: only the picked choice moves the theme.
const DARK: DarkQuery = { matches: true, addEventListener: () => undefined };
// A light one: «как на устройстве» and «тёмная» differ only here.
const LIGHT: DarkQuery = { matches: false, addEventListener: () => undefined };

function mount(root: HTMLElement, device = DARK): void {
  root.append(pageElement("settings"), pageElement("confirm"));
  const theme = themeControl(root, device);
  const color = colorControl(root);
  const size = sizeControl(root);
  const density = densityControl(root);
  connect(root, {
    catalog: catalogOf(ru),
    actions: {
      ...theme.actions,
      ...color.actions,
      ...size.actions,
      ...density.actions,
      eraseData: () => undefined,
    },
  });
}

// A theme choice is found by its word, not by the attribute under test: a
// swapped data-arg-theme must fail the test.
function choice(root: HTMLElement, key: string): HTMLInputElement {
  const input = root
    .querySelector(`label [data-t="${key}"]`)
    ?.closest("label")
    ?.querySelector("input");
  if (!(input instanceof HTMLInputElement)) {
    throw new Error(`no theme choice ${key}`);
  }
  return input;
}

// The radios of one fieldset, found by its legend.
function radios(root: HTMLElement, legend = "settings.theme"): HTMLInputElement[] {
  const fieldset = root.querySelector(`#settings legend[data-t="${legend}"]`)?.closest("fieldset");
  return [...(fieldset?.querySelectorAll<HTMLInputElement>("input[type=radio]") ?? [])];
}

test("settings: three theme choices in one group, «как на устройстве» checked", (root) => {
  mount(root);
  const all = radios(root);
  assertEquals(all.length, 3, "three theme choices");
  assertEquals(
    all.map((r) => r.name),
    ["theme", "theme", "theme"],
    "one group",
  );
  assertEquals(
    all.map((r) => r.checked),
    [true, false, false],
    "only «как на устройстве» is checked",
  );
});

test("settings: a picked choice sets the theme at once", (root) => {
  mount(root);
  const dark = () => root.classList.contains("dark");
  assertEquals(dark(), true, "a dark device starts dark");
  choice(root, "settings.theme.light").click();
  assertEquals(dark(), false, "light");
  choice(root, "settings.theme.dark").click();
  assertEquals(dark(), true, "dark");
  choice(root, "settings.theme.light").click();
  assertEquals(dark(), false, "light again");
  choice(root, "settings.theme.device").click();
  assertEquals(dark(), true, "back to the device");
});

test("settings: «как на устройстве» on a light device is light", (root) => {
  mount(root, LIGHT);
  const dark = () => root.classList.contains("dark");
  assertEquals(dark(), false, "a light device starts light");
  choice(root, "settings.theme.dark").click();
  assertEquals(dark(), true, "dark");
  choice(root, "settings.theme.device").click();
  assertEquals(dark(), false, "back to the device");
});

test("settings: a kept choice is the checked one", (root) => {
  root.append(pageElement("settings"));
  const theme = themeControl(root, DARK, { load: () => "light", save: () => undefined });
  markThemeChoice(root, theme.choice());
  assertEquals(
    radios(root).map((r) => r.checked),
    [false, true, false],
    "only «светлая» is checked",
  );
  assertEquals(choice(root, "settings.theme.light").checked, true);
});

test("settings: three color choices in one group after the theme, «Фиолетовый» checked", (root) => {
  mount(root);
  assertEquals(
    [...root.querySelectorAll("#settings fieldset > legend")].map((l) => l.getAttribute("data-t")),
    [
      "settings.theme",
      "settings.color",
      "settings.size",
      "settings.density",
      "settings.data",
      "settings.about",
    ],
    "the colour right after the theme",
  );
  const all = radios(root, "settings.color");
  assertEquals(
    all.map((r) => r.name),
    ["color", "color", "color"],
    "one group",
  );
  assertEquals(
    all.map((r) => r.closest("label")?.querySelector("[data-t]")?.getAttribute("data-t")),
    ["settings.color.purple", "settings.color.green", "settings.color.orange"],
    "«Фиолетовый», «Зелёный», «Оранжевый»",
  );
  assertEquals(
    all.map((r) => r.checked),
    [true, false, false],
    "only «Фиолетовый» is checked",
  );
});

test("settings: a picked color sets the class at once", (root) => {
  mount(root);
  const classes = () => [
    root.classList.contains("color-green"),
    root.classList.contains("color-orange"),
  ];
  assertEquals(classes(), [false, false], "«Фиолетовый» to start");
  choice(root, "settings.color.green").click();
  assertEquals(classes(), [true, false], "«Зелёный»");
  choice(root, "settings.color.orange").click();
  assertEquals(classes(), [false, true], "«Оранжевый»");
  choice(root, "settings.color.purple").click();
  assertEquals(classes(), [false, false], "«Фиолетовый» again");
  assertEquals(root.classList.contains("size-medium"), false, "the size untouched");
});

test("settings: three size choices in one group after the theme, «Крупный» checked", (root) => {
  mount(root);
  assertEquals(
    [...root.querySelectorAll("#settings fieldset > legend")].map((l) => l.getAttribute("data-t")),
    [
      "settings.theme",
      "settings.color",
      "settings.size",
      "settings.density",
      "settings.data",
      "settings.about",
    ],
    "the colour right after the theme, the size and the density after it",
  );
  const all = radios(root, "settings.size");
  assertEquals(
    all.map((r) => r.name),
    ["size", "size", "size"],
    "one group",
  );
  assertEquals(
    all.map((r) => r.closest("label")?.querySelector("[data-t]")?.getAttribute("data-t")),
    ["settings.size.large", "settings.size.medium", "settings.size.small"],
    "«Крупный», «Средний», «Мелкий»",
  );
  assertEquals(
    all.map((r) => r.checked),
    [true, false, false],
    "only «Крупный» is checked",
  );
});

test("settings: a picked size sets the class at once", (root) => {
  mount(root);
  const classes = () => [
    root.classList.contains("size-medium"),
    root.classList.contains("size-small"),
  ];
  assertEquals(classes(), [false, false], "«Крупный» to start");
  choice(root, "settings.size.medium").click();
  assertEquals(classes(), [true, false], "«Средний»");
  choice(root, "settings.size.small").click();
  assertEquals(classes(), [false, true], "«Мелкий»");
  choice(root, "settings.size.large").click();
  assertEquals(classes(), [false, false], "«Крупный» again");
  assertEquals(root.classList.contains("dark"), true, "the theme untouched");
});

test("settings: two density choices in one group after the size, «Обычная» checked", (root) => {
  mount(root);
  assertEquals(
    [...root.querySelectorAll("#settings fieldset > legend")].map((l) => l.getAttribute("data-t")),
    [
      "settings.theme",
      "settings.color",
      "settings.size",
      "settings.density",
      "settings.data",
      "settings.about",
    ],
    "the density right after the size",
  );
  const all = radios(root, "settings.density");
  assertEquals(
    all.map((r) => r.name),
    ["density", "density"],
    "one group",
  );
  assertEquals(
    all.map((r) => r.closest("label")?.querySelector("[data-t]")?.getAttribute("data-t")),
    ["settings.density.normal", "settings.density.compact"],
    "«Обычная», «Компактная»",
  );
  assertEquals(
    all.map((r) => r.checked),
    [true, false],
    "only «Обычная» is checked",
  );
});

test("settings: a picked density sets the class at once", (root) => {
  mount(root);
  const compact = () => root.classList.contains("density-compact");
  assertEquals(compact(), false, "«Обычная» to start");
  choice(root, "settings.density.compact").click();
  assertEquals(compact(), true, "«Компактная»");
  choice(root, "settings.density.normal").click();
  assertEquals(compact(), false, "«Обычная» again");
  assertEquals(root.classList.contains("size-medium"), false, "the size untouched");
});

// «Данные»: one line on the storage and «Стереть все данные».
// Lines are found by their words, not by the data-show
// under test.
function shownData(guard: StorageGuard): string[] {
  const root = document.createElement("div");
  root.append(pageElement("settings"), pageElement("confirm"));
  const ui = connect(root, {
    catalog: catalogOf(ru),
    actions: {
      setTheme: () => undefined,
      setColor: () => undefined,
      setSize: () => undefined,
      setDensity: () => undefined,
      eraseData: () => undefined,
    },
  });
  ui.render({ settings: settingsView(guard, "test") });
  const keys = [
    "settings.persisted",
    "settings.notPersisted",
    "settings.persistUnknown",
    "settings.inApp",
    "settings.erase",
  ];
  const shown = keys.filter((key) => {
    const el = root.querySelector(`[data-t="${key}"]`);
    return el !== null && el.closest("[hidden]") === null;
  });
  ui.disconnect();
  return shown;
}

test("settings: «Данные» names the storage state, one line of four, and offers erasing", () => {
  assertEquals(shownData("persisted"), ["settings.persisted", "settings.erase"]);
  assertEquals(shownData("not-persisted"), ["settings.notPersisted", "settings.erase"]);
  assertEquals(shownData("unknown"), ["settings.persistUnknown", "settings.erase"]);
  assertEquals(shownData("app"), ["settings.inApp", "settings.erase"]);
});

test("settings: the version of the build reads in full under «О приложении»", (root) => {
  root.append(pageElement("settings"), pageElement("confirm"));
  const ui = connect(root, {
    catalog: catalogOf(ru),
    actions: {
      setTheme: () => undefined,
      setColor: () => undefined,
      setSize: () => undefined,
      setDensity: () => undefined,
      eraseData: () => undefined,
    },
  });
  ui.render({ settings: settingsView("app", "0.5, 02.01.2027, e2306b76e4") });
  const about = root.querySelector('legend[data-t="settings.about"]')?.closest("fieldset");
  assertEquals(about?.querySelector("legend")?.textContent, "О приложении");
  assertEquals(about?.querySelector("p")?.textContent, "Версия 0.5, 02.01.2027, e2306b76e4");
  ui.disconnect();
});

function control(root: HTMLElement, key: string): HTMLButtonElement {
  const button = root.querySelector(`[data-t="${key}"]`)?.closest("button");
  if (!(button instanceof HTMLButtonElement)) {
    throw new Error(`no button ${key}`);
  }
  return button;
}

async function until(done: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 200; i += 1) {
    if (await done()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

let devices = 0;

function newDeviceId(): DeviceId {
  devices += 1;
  const id = deviceId(`00000000-0000-4000-8000-${(7000 + devices).toString(16).padStart(12, "0")}`);
  if (!id.ok) {
    throw new Error("fixture device");
  }
  return id.value;
}

// «Стереть все данные» on a real base: the question first; «Нет» keeps
// everything, «Да» deletes the whole base, and the next start is empty with a
// new device (the page then starts again on the choice, src/main.ts).
test("settings: «Стереть все данные» asks; «Нет» keeps the base, «Да» erases it", async (root) => {
  const name = `z4ka-test-erase-${Date.now()}`;
  try {
    const base = await openBase(name, newDeviceId);
    const j = journal();
    j.client(1, "Лань");
    const [event] = j.events;
    if (event === undefined) {
      throw new Error("fixture");
    }
    await writeExample(base.journal.store, [event]);
    let erased = false;
    root.append(pageElement("settings"), pageElement("confirm"));
    const ui = connect(root, {
      catalog: catalogOf(ru),
      actions: {
        setTheme: () => undefined,
        setColor: () => undefined,
        setSize: () => undefined,
        setDensity: () => undefined,
        eraseData: async () => {
          await eraseBase(name, base.journal);
          erased = true;
        },
      },
    });
    ui.render({ settings: settingsView("persisted", "test") });
    const dialog = root.querySelector("dialog");
    control(root, "settings.erase").click();
    await until(() => dialog?.open === true, "the question");
    assertEquals(
      root.querySelector("[data-confirm-text]")?.textContent,
      ru["settings.erase.confirm"],
    );
    control(dialog ?? root, "confirm.no").click();
    await until(() => dialog?.open === false, "the answer");
    assertEquals((await base.journal.store.all()).length, 1, "«Нет» keeps the base");
    control(root, "settings.erase").click();
    await until(() => dialog?.open === true, "the question again");
    control(dialog ?? root, "confirm.yes").click();
    await until(() => erased, "the erasing");
    const again = await openBase(name, newDeviceId);
    assertEquals(again.isEmpty, true, "the base is empty");
    assert(again.journal.device !== base.journal.device, "a new device");
    again.journal.close();
    ui.disconnect();
  } finally {
    await deleteJournal(name);
  }
});

test("settings: the color group reads «Цвет» — «Фиолетовый», «Зелёный», «Оранжевый»", (root) => {
  root.append(pageElement("settings"), pageElement("confirm"));
  const ui = connect(root, {
    catalog: catalogOf(ru),
    actions: {
      setTheme: () => undefined,
      setColor: () => undefined,
      setSize: () => undefined,
      setDensity: () => undefined,
      eraseData: () => undefined,
    },
  });
  ui.render({ settings: settingsView("persisted", "test") });
  const legend = root.querySelector('#settings legend[data-t="settings.color"]');
  assertEquals(legend?.textContent, "Цвет", "the legend");
  assertEquals(
    radios(root, "settings.color").map((r) => r.closest("label")?.textContent),
    ["Фиолетовый", "Зелёный", "Оранжевый"],
    "the choices",
  );
  ui.disconnect();
});
