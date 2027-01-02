// Bundle entry point (esbuild src/main.ts). Shell code lives in src/shell/,
// pure logic in src/domain/; dependencies go one way: shell → domain. The
// markup is bound to the code by src/bind/.
import { type Action, connect, type Submit } from "./bind/bind.ts";
import {
  type BlockId,
  blockId,
  type ClientId,
  clientId,
  type DeviceId,
  deviceId,
  type EventId,
  eventId,
  type LessonId,
  lessonId,
  type PaymentId,
  paymentId,
} from "./domain/ids.brand.ts";
import { ok } from "./domain/result.ts";
import { type Time, time } from "./domain/time.brand.ts";
import ru from "./i18n/ru.json" with { type: "json" };
import { screenBack } from "./shell/back.ts";
import { BASE, eraseBase, openBase, writeExample } from "./shell/base.ts";
import { type ClientCardView, clientCardScreen } from "./shell/client_card.ts";
import { type ClientNewView, clientNewScreen } from "./shell/client_new.ts";
import { colorControl, localColorMemory, markColorChoice } from "./shell/color.ts";
import { demoJournal } from "./shell/demo.ts";
import { DENSITY_KEY, densityControl, markDensityChoice } from "./shell/density.ts";
import { catalogOf } from "./shell/i18n.ts";
import { keyboardWatch } from "./shell/keyboard.ts";
import { type LessonNewView, lessonNewScreen } from "./shell/lesson_new.ts";
import { type LookMemory, localLookMemory } from "./shell/look.ts";
import type { MarkupAction, MarkupSubmit, MarkupView } from "./shell/markup.gen.ts";
import { notice } from "./shell/notice.ts";
import { isAndroidShell, startOffline } from "./shell/offline.ts";
import { type PanelView, panelScreen, resetTools } from "./shell/panel.ts";
import { type PaymentView, paymentScreen } from "./shell/payment.ts";
import { protectStorage } from "./shell/persist.ts";
import { screenRouter } from "./shell/router.ts";
import { type ScheduleView, scheduleScreen } from "./shell/schedule.ts";
import { serial } from "./shell/serial.ts";
import { settingsView, startMove } from "./shell/settings.ts";
import { localSizeMemory, markSizeChoice, type SizeMemory, sizeControl } from "./shell/size.ts";
import { sketchSubmits } from "./shell/sketch.ts";
import {
  localThemeMemory,
  markThemeChoice,
  type ThemeMemory,
  themeControl,
} from "./shell/theme.ts";
import { uuidV4 } from "./shell/uuid.ts";
import { holdWriterLock, WRITER_LOCK } from "./shell/writer_lock.ts";

const version = ok(__APP_VERSION__);
if (version.ok) {
  document.documentElement.dataset["appVersion"] = version.value;
}

// Before the first render, so no content ever shows in the wrong theme: the
// screens stay cloaked until then. The page itself is painted earlier, before
// this module runs, blank and as the device is, light or dark (app.css): only
// a kept choice other than the device's may still see the wrong one for a
// moment.
// The kept choice (src/shell/theme.ts); a page whose localStorage is
// blocked keeps it for the session only.
function themeMemory(): ThemeMemory | undefined {
  try {
    return localThemeMemory(window.localStorage);
  } catch {
    return undefined;
  }
}
const theme = themeControl(
  document.body,
  matchMedia("(prefers-color-scheme: dark)"),
  themeMemory(),
);
markThemeChoice(document, theme.choice());

// The same for the colour (src/shell/color.ts): color-green or color-orange on
// <html> before the first render, so the first screen is already the kept
// palette.
function colorMemory(): LookMemory | undefined {
  try {
    return localColorMemory(window.localStorage);
  } catch {
    return undefined;
  }
}
const color = colorControl(document.documentElement, colorMemory());
markColorChoice(document, color.choice());

// The same for the text size (src/shell/size.ts): the class on <html> is set
// before the first render, so the first screen is already the kept size.
function sizeMemory(): SizeMemory | undefined {
  try {
    return localSizeMemory(window.localStorage);
  } catch {
    return undefined;
  }
}
const size = sizeControl(document.documentElement, sizeMemory());
markSizeChoice(document, size.choice());

// The same for the density (src/shell/density.ts): density-compact on <html>
// before the first render, so the first screen is already the kept density.
function densityMemory(): LookMemory | undefined {
  try {
    return localLookMemory(window.localStorage, DENSITY_KEY);
  } catch {
    return undefined;
  }
}
const density = densityControl(document.documentElement, densityMemory());
markDensityChoice(document, density.choice());

const catalog = catalogOf(ru);

// One screen at a time, switched by the router; <main> stays cloaked until
// the first render, so the first screen shows with its content. A screen left
// for good puts its forms back: leaving a form is its cancel.
const router = screenRouter(window, document.body, {
  onDrop: (id) => {
    for (const form of document.querySelectorAll<HTMLFormElement>(`#${id} form`)) {
      form.reset();
    }
    if (id === "client-new") {
      clientNew.reset();
    }
  },
});
const back = screenBack(window, router);
if (window.visualViewport !== null) {
  keyboardWatch(document, window.visualViewport);
}

// The clock and the id generator of the domain come from here.
function now(): Time {
  const t = time(Date.now());
  if (!t.ok) {
    throw new Error("the clock is not a safe integer");
  }
  return t.value;
}

function newUuid(): string {
  return uuidV4((bytes) => crypto.getRandomValues(bytes));
}

function newEventId(): EventId {
  const id = eventId(newUuid());
  if (!id.ok) {
    throw new Error("uuidV4 gave a non-canonical UUID");
  }
  return id.value;
}

function newDeviceId(): DeviceId {
  const id = deviceId(newUuid());
  if (!id.ok) {
    throw new Error("uuidV4 gave a non-canonical UUID");
  }
  return id.value;
}

function newClientId(): ClientId {
  const id = clientId(newUuid());
  if (!id.ok) {
    throw new Error("uuidV4 gave a non-canonical UUID");
  }
  return id.value;
}

function newLessonId(): LessonId {
  const id = lessonId(newUuid());
  if (!id.ok) {
    throw new Error("uuidV4 gave a non-canonical UUID");
  }
  return id.value;
}

function newBlockId(): BlockId {
  const id = blockId(newUuid());
  if (!id.ok) {
    throw new Error("uuidV4 gave a non-canonical UUID");
  }
  return id.value;
}

function newPaymentId(): PaymentId {
  const id = paymentId(newUuid());
  if (!id.ok) {
    throw new Error("uuidV4 gave a non-canonical UUID");
  }
  return id.value;
}

// The same step back as a step's «Назад» (src/shell/back.ts), after a save.
function goBack(): void {
  if (router.canGoBack()) {
    window.history.back();
  } else {
    router.replace("panel");
  }
}

// One writer: while another window holds the app, this one says so and
// waits (src/shell/writer_lock.ts); <main> stays cloaked meanwhile.
const otherWindow = document.getElementById("other-window");
let otherWindowText: ReturnType<typeof connect> | undefined;
await holdWriterLock("locks" in navigator ? navigator.locks : undefined, WRITER_LOCK, () => {
  if (otherWindow !== null) {
    otherWindowText = connect(otherWindow, { catalog, actions: {} });
    otherWindowText.render({});
    otherWindow.hidden = false;
  }
});
if (otherWindow !== null) {
  otherWindowText?.disconnect();
  otherWindow.hidden = true;
}

// One base for all the screens: the master's clients and, if asked for, the
// made-up ones of the example side by side (src/shell/base.ts).
const [storageGuard, base] = await Promise.all([
  protectStorage(
    "storage" in navigator ? navigator.storage : undefined,
    isAndroidShell(location.hostname),
  ),
  // Erased in another window (a page without Web Locks): start again.
  openBase(BASE, newDeviceId, () => window.location.reload()),
]);
const store = base.journal.store;
const device = base.journal.device;
// Every read-and-append of every screen, one at a time (src/shell/serial.ts).
const writes = serial();

// The empty start offers its choice on a screen of its own, over the panel:
// «Добавить клиента» jumps as the bar does and leaves it behind.
const move = startMove(router.current(), base.isEmpty);
if (move === "open-start" && document.getElementById("start") !== null) {
  router.open("start");
} else if (move === "to-panel") {
  router.replace("panel");
}

// The empty start: the example is written into the
// base and the page starts again with it.
async function showExample(): Promise<void> {
  const [first, ...rest] = demoJournal(now());
  if (first === undefined) {
    throw new Error("showExample: the demo journal is empty");
  }
  await writes(() => writeExample(store, [first, ...rest]));
  router.replace("panel");
  window.location.reload();
}

// «Стереть все данные», after its question: after
// the writes already queued, the whole base is deleted and the page starts
// again on the empty start's choice, with a new base.
// The page starts again even if the delete fails: the journal is closed by
// then, and the base is either gone or still there whole.
async function eraseData(): Promise<void> {
  try {
    await writes(() => eraseBase(BASE, base.journal));
  } finally {
    router.replace("panel");
    window.location.reload();
  }
}

// One view per page: bind draws the whole view at once, so each screen keeps
// its last view and the page draws them together. Nothing is drawn before the
// first panel view.
let panelView: PanelView | undefined;
let clientNewView: ClientNewView | undefined;
let lessonNewView: LessonNewView | undefined;
let scheduleView: ScheduleView | undefined;
let paymentView: PaymentView | undefined;
let cardView: ClientCardView | undefined;

// The page reads every screen's view at every render (bind walks the whole
// page), so nothing is drawn until each screen has one; the type of what is
// drawn is generated from the page (markup.gen.ts, `go-task gen`): a field
// the markup reads and the view lacks, or holds with another type, does not
// compile.
function draw(): void {
  if (
    panelView === undefined ||
    clientNewView === undefined ||
    lessonNewView === undefined ||
    scheduleView === undefined ||
    paymentView === undefined ||
    cardView === undefined
  ) {
    return;
  }
  const view: MarkupView = {
    panel: panelView,
    settings: settingsView(storageGuard, __APP_VERSION__),
    clientNew: clientNewView,
    lessonNew: lessonNewView,
    schedule: scheduleView,
    payment: paymentView,
    client: cardView,
  };
  ui.render(view);
}

// «Состоялось» taken off, on the panel, in the schedule or in the card: what it did.
const unmarked = document.getElementById("unmarked");
const onUnmarked = unmarked === null ? () => undefined : notice(unmarked);

// A payment cancelled or a block removed in the card: what is owed now.
const paymentVoided = document.getElementById("payment-voided");
const blockRemoved = document.getElementById("block-removed");
const onVoided = {
  payment: paymentVoided === null ? () => undefined : notice(paymentVoided),
  block: blockRemoved === null ? () => undefined : notice(blockRemoved),
};

// A client put in the archive, or taken back, in the card.
const archivedNotice = document.getElementById("archived");
const restoredNotice = document.getElementById("restored");
const onArchived = archivedNotice === null ? () => undefined : notice(archivedNotice);
const onRestored = restoredNotice === null ? () => undefined : notice(restoredNotice);

// Opens a question of the card, a dialog of its own.
function ask(id: string): void {
  const question = document.getElementById(id);
  if (!(question instanceof HTMLDialogElement)) {
    throw new Error(`ask: no dialog #${id}`);
  }
  if (!question.open) {
    question.showModal();
  }
}

const panel = panelScreen({
  store,
  writes,
  now,
  newEventId,
  device,
  locale: document.documentElement.lang,
  onUnmarked,
  onHeld: async () => {
    await schedule.refresh();
    await card.refresh();
  },
  resetTools: () => resetTools(document),
  show: (view) => {
    panelView = view;
    draw();
  },
});

const schedule = scheduleScreen({
  store,
  writes,
  now,
  newEventId,
  device,
  locale: document.documentElement.lang,
  onUnmarked,
  onHeld: async () => {
    await panel.refresh();
    await card.refresh();
  },
  reset: (el) => ui.reset(el),
  show: (view) => {
    scheduleView = view;
    draw();
  },
});

const clientNew = clientNewScreen({
  store,
  writes,
  now,
  newEventId,
  device,
  newClientId,
  onSaved: () => panel.refresh(),
  goBack,
  show: (view) => {
    clientNewView = view;
    draw();
  },
});
clientNewView = clientNew.initial;

const lessonNew = lessonNewScreen({
  store,
  writes,
  resetForms: () => {
    for (const form of document.querySelectorAll<HTMLFormElement>("#lesson-new form")) {
      form.reset();
    }
  },
  now,
  newEventId,
  device,
  newLessonId,
  locale: document.documentElement.lang,
  isOpen: () => router.current() === "lesson-new",
  openScreen: () => router.open("lesson-new"),
  openAbove: () => router.open("lesson-new"),
  onSaved: async () => {
    await panel.refresh();
    await schedule.refresh();
    await card.refresh();
  },
  goBack,
  show: (view) => {
    lessonNewView = view;
    draw();
  },
});

const payment = paymentScreen({
  store,
  writes,
  resetForms: () => {
    for (const form of document.querySelectorAll<HTMLFormElement>("#payment form")) {
      form.reset();
    }
  },
  now,
  newEventId,
  device,
  newBlockId,
  newPaymentId,
  locale: document.documentElement.lang,
  openScreen: () => router.open("payment"),
  onSaved: async () => {
    await panel.refresh();
    await card.refresh();
  },
  goBack,
  show: (view) => {
    paymentView = view;
    draw();
  },
});
paymentView = payment.initial;

const card = clientCardScreen({
  store,
  writes,
  now,
  newEventId,
  device,
  locale: document.documentElement.lang,
  openScreen: () => router.open("client"),
  openPayment: (client, start) => payment.open(client, start),
  newLesson: (client) => lessonNew.openFor(client),
  onUnmarked,
  askVoidPayment: () => ask("void-payment"),
  askArchive: () => ask("archive-client"),
  onArchived: (isArchived) => (isArchived ? onArchived() : onRestored()),
  onVoided: (what) => onVoided[what](),
  onChanged: async () => {
    await panel.refresh();
    await schedule.refresh();
  },
  show: (view) => {
    cardView = view;
    draw();
  },
});
cardView = card.initial;

// Every action and submit the page names has its handler: the names are
// generated from the page (markup.gen.ts), a missing one does not compile.
const actions: Readonly<Record<MarkupAction, Action>> = {
  showExample,
  eraseData,
  ...panel.actions,
  ...schedule.actions,
  ...clientNew.actions,
  ...lessonNew.actions,
  ...payment.actions,
  ...card.actions,
  ...theme.actions,
  ...color.actions,
  ...size.actions,
  ...density.actions,
  ...router.actions,
  ...back.actions,
};
const submits: Readonly<Record<MarkupSubmit, Submit>> = {
  ...sketchSubmits,
  ...clientNew.submits,
  ...lessonNew.submits,
  ...payment.submits,
};

const ui = connect(document.documentElement, { catalog, actions, submits });

// The payment form and the client card open with a client only: opened by
// their address (a reload), they have none, and the panel stands in their
// place.
if (router.current() === "payment" || router.current() === "client") {
  router.replace("panel");
}

await lessonNew.prepare();
await schedule.refresh();
await panel.refresh();

// The first render is done: the page check (cmd/browsertest page) waits for
// this mark before it looks at what the render left behind.
document.documentElement.dataset["appReady"] = "";

// After the first render: the worker's install fetches every file of the app
// again, and the first screen must not wait for it (src/shell/offline.ts).
startOffline(window);
