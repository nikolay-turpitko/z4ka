// Render timing of bind on a panel-sized screen (bench/bind-panel.html): the
// estimate to check is "the heaviest screen (a panel of ~30
// clients) fits a frame (~16 ms) on a weak Android". Synthetic markup and
// data, not a product screen. Run: go-task bench-bind, then open the page on
// the phone (README, "Замер bind").
//
// Each measured step runs at the start of its own animation frame: render,
// then a forced style and layout (what the browser would do before painting
// anyway), then the gap to the next frame shows whether the frame was missed.
// Paint and raster are not visible to JS and are not in the numbers.

import { type Binding, connect } from "../bind/bind.ts";

type Client = {
  readonly id: string;
  readonly name: string;
  readonly phone: string;
  readonly phoneHint: string;
  readonly nextVisit: string;
  readonly balance: string;
  readonly isDebtor: boolean;
  readonly isDue: boolean;
  readonly isPaused: boolean;
  readonly note: string;
  readonly noNote: boolean;
  readonly payOff: boolean;
};
type Panel = { readonly count: string; readonly clients: readonly Client[] };

const catalog = new Map([
  ["panel.title", "Клиенты"],
  ["panel.add", "Добавить"],
  ["row.debt", "долг"],
  ["row.due", "пора"],
  ["row.pay", "Оплата"],
  ["row.open", "Открыть карточку"],
]);
const actions = { add: () => undefined, pay: () => undefined, open: () => undefined };

const names = ["Анна", "Борис", "Вера", "Глеб", "Дарья", "Егор", "Жанна", "Зоя", "Игорь", "Ксения"];
const days = ["пн", "вт", "ср", "чт", "пт", "сб", "вс"];

function client(i: number, shift: number): Client {
  const debt = (i * 7 + shift) % 5 === 0;
  const amount = ((i * 1300 + shift * 100) % 9000) + 500;
  return {
    id: `c${i}`,
    name: `${names[i % names.length] ?? ""} ${String.fromCharCode(0x410 + (i % 28))}.`,
    phone: `+7 900 ${String(100 + i).padStart(3, "0")}-${String(10 + i).padStart(2, "0")}-00`,
    phoneHint: "Позвонить",
    nextVisit: `${days[(i + shift) % 7] ?? ""}, ${1 + ((i + shift) % 28)} дек`,
    balance: `${debt ? "−" : ""}${amount.toLocaleString("ru-RU")} ₽`,
    isDebtor: debt,
    isDue: (i + shift) % 4 === 0,
    isPaused: i % 11 === 0,
    note: i % 3 === 0 ? "" : "абонемент: 3 из 8",
    noNote: i % 3 === 0,
    payOff: !debt,
  };
}

function panel(clients: readonly Client[]): Panel {
  return { count: String(clients.length), clients };
}

const N = 30;
const base = Array.from({ length: N }, (_, i) => client(i, 0));
const views = {
  same: [panel(base), panel(base)],
  edit: [
    panel(base),
    panel(base.map((c, i) => (i === 7 ? { ...c, balance: "−900 ₽", isDebtor: true } : c))),
  ],
  moveOne: [
    panel(base),
    panel([base[N - 1], ...base.slice(0, N - 1)].filter((c) => c !== undefined)),
  ],
  reverse: [panel(base), panel([...base].reverse())],
  allFields: [panel(base), panel(Array.from({ length: N }, (_, i) => client(i, 1)))],
} as const;

const frame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));

type Sample = {
  readonly connect: number;
  readonly render: number;
  readonly layout: number;
  readonly gap: number;
};

function stage(): HTMLElement {
  const el = document.getElementById("stage");
  const tpl = document.getElementById("panel");
  if (el === null || !(tpl instanceof HTMLTemplateElement)) {
    throw new Error("bench page markup is missing");
  }
  el.replaceChildren(tpl.content.cloneNode(true));
  return el;
}

// One step at the start of a frame; gap = time to the next frame.
async function step(fn: () => number): Promise<Sample> {
  const start = await frame();
  const t0 = performance.now();
  const connectMs = fn();
  const t1 = performance.now();
  document.body.getBoundingClientRect(); // forced style and layout
  const t2 = performance.now();
  const next = await frame();
  return { connect: connectMs, render: t1 - t0 - connectMs, layout: t2 - t1, gap: next - start };
}

async function firstRenders(n: number): Promise<Sample[]> {
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    out.push(
      await step(() => {
        const root = stage();
        const c0 = performance.now();
        const ui = connect(root, { catalog, actions });
        const c1 = performance.now();
        ui.render(views.same[0]);
        return c1 - c0;
      }),
    );
  }
  return out;
}

async function rerenders(pair: readonly [Panel, Panel], n: number): Promise<Sample[]> {
  const ui: Binding = connect(stage(), { catalog, actions });
  // Warm-up, not measured: otherwise the scenario that runs first pays for
  // the JIT of the whole render path.
  for (let i = 0; i < 10; i++) {
    ui.render(pair[i % 2] ?? pair[0]);
  }
  ui.render(pair[0]);
  await frame();
  const out: Sample[] = [];
  for (let i = 0; i < n; i++) {
    const view = pair[(i + 1) % 2] ?? pair[0];
    out.push(
      await step(() => {
        ui.render(view);
        return 0;
      }),
    );
  }
  ui.disconnect();
  return out;
}

// Back-to-back renders with no frame between them: the CPU stays busy, so
// frequency scaling of an idle phone does not enter the number (ms per render).
function burst(pair: readonly [Panel, Panel], n: number): number {
  const ui = connect(stage(), { catalog, actions });
  for (let i = 0; i < 10; i++) {
    ui.render(pair[i % 2] ?? pair[0]);
  }
  const t0 = performance.now();
  for (let i = 0; i < n; i++) {
    ui.render(pair[i % 2] ?? pair[0]);
  }
  const ms = (performance.now() - t0) / n;
  ui.disconnect();
  return r1(ms);
}

function quantile(xs: readonly number[], q: number): number {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? Number.NaN;
}

const r1 = (x: number): number => Math.round(x * 10) / 10;

function summary(samples: readonly Sample[], vsync: number) {
  const work = samples.map((s) => s.connect + s.render + s.layout);
  return {
    n: samples.length,
    connect: r1(
      quantile(
        samples.map((s) => s.connect),
        0.5,
      ),
    ),
    render: r1(
      quantile(
        samples.map((s) => s.render),
        0.5,
      ),
    ),
    layout: r1(
      quantile(
        samples.map((s) => s.layout),
        0.5,
      ),
    ),
    workMedian: r1(quantile(work, 0.5)),
    workP90: r1(quantile(work, 0.9)),
    workMax: r1(Math.max(...work)),
    // A gap longer than 1.5 refresh intervals: the frame was missed.
    missed: samples.filter((s) => s.gap > vsync * 1.5).length,
  };
}

async function main(): Promise<void> {
  const out = document.getElementById("out");
  // Refresh interval: the median gap between idle frames.
  let last = await frame();
  const gaps: number[] = [];
  for (let i = 0; i < 30; i++) {
    const t = await frame();
    gaps.push(t - last);
    last = t;
  }
  const vsync = quantile(gaps, 0.5);

  const cold = await firstRenders(1);
  const first = await firstRenders(20);
  const result = {
    ua: navigator.userAgent,
    cores: navigator.hardwareConcurrency,
    vsync: r1(vsync),
    rows: N,
    firstCold: summary(cold, vsync),
    first: summary(first, vsync),
    edit: summary(await rerenders(views.edit, 40), vsync),
    moveOne: summary(await rerenders(views.moveOne, 40), vsync),
    reverse: summary(await rerenders(views.reverse, 40), vsync),
    allFields: summary(await rerenders(views.allFields, 40), vsync),
    same: summary(await rerenders(views.same, 40), vsync),
  };
  burst(views.allFields, 100); // warm-up: the first burst pays for the JIT
  const bursts = {
    same: burst(views.same, 100),
    edit: burst(views.edit, 100),
    moveOne: burst(views.moveOne, 100),
    allFields: burst(views.allFields, 100),
  };
  const text = JSON.stringify({ ...result, bursts });
  document.title = `done ${text}`;
  if (out !== null) {
    out.textContent = JSON.stringify({ ...result, bursts }, null, 1);
  }
}

main().catch((e: unknown) => {
  document.title = `error ${e instanceof Error ? e.message : String(e)}`;
});
