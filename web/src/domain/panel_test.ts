// The clients panel view from the folded state: counters, status, ordering,
// filters. Values derived from the blocks.
import { assertEquals, assertThrows } from "../testing/assert.ts";
import { decodeEvent } from "./event_codec.ts";
import { client, DAY, HOUR, journal, lesson, MINUTE, ms, T0 } from "./fixture_test.ts";
import { fold } from "./fold.ts";
import { parseMoney } from "./money_input.ts";
import {
  archivedRows,
  filterRows,
  PANEL_DEFAULTS,
  type PanelRow,
  panelRows,
  parseFilter,
  searchRows,
} from "./panel.ts";

const NOW = T0 + 10 * DAY;

// A journal with lessons that took place in the past: attend() writes a
// lesson and its completion for a client.
function fixture() {
  const j = journal();
  let next = 0;
  return {
    j,
    attend(c: number, times: number) {
      for (let i = 0; i < times; i++) {
        next += 1;
        j.lesson(next, c, T0 + next * HOUR);
        j.completed(next);
      }
    },
    plan(c: number, startsAt: number): number {
      next += 1;
      j.lesson(next, c, startsAt);
      return next;
    },
  };
}

function rows(f: ReturnType<typeof fixture>, now = NOW): readonly PanelRow[] {
  return panelRows(fold(f.j.events), ms(now));
}

function only(f: ReturnType<typeof fixture>, now = NOW): PanelRow {
  const all = rows(f, now);
  const first = all[0];
  if (all.length !== 1 || first === undefined) {
    throw new Error(`expected one row, got ${all.length}`);
  }
  return first;
}

// The sketch of the panel, on real data.
function sketch() {
  const f = fixture();
  f.j.client(1, "Игорь");
  f.j.block(1, 1, 8, T0);
  f.j.paid(1, 1, 1, 4);
  f.attend(1, 8);
  f.j.client(2, "Кира");
  f.j.block(2, 2, 5, T0);
  f.j.paid(2, 2, 2, 5);
  f.attend(2, 3);
  f.plan(2, NOW + 2 * DAY);
  f.j.client(3, "Нина");
  f.j.block(3, 3, 5, T0);
  f.j.paid(3, 3, 3, 5);
  f.attend(3, 4);
  f.plan(3, NOW + DAY);
  f.j.client(4, "Пётр");
  f.j.block(4, 4, 5, T0);
  f.j.paid(4, 4, 4, 5);
  f.attend(4, 5);
  const now = f.plan(4, NOW + 10 * MINUTE);
  f.j.client(5, "Оля");
  f.j.block(5, 5, 8, T0);
  f.j.paid(5, 5, 5, 8);
  f.attend(5, 4);
  f.j.client(6, "Вера");
  return Object.assign(f, { petrNow: now });
}

Deno.test("panel: the sketch journal gives the sketch rows, most urgent first", () => {
  const f = sketch();
  assertEquals(
    rows(f).map((r) => [r.alias, r.status, r.debt, r.remaining, r.purchased]),
    [
      ["Пётр", "ended", 0, 0, 0],
      ["Игорь", "overdue", 4, 0, 0],
      ["Нина", "low", 0, 1, 5],
      ["Кира", "low", 0, 2, 5],
      ["Оля", "ok", 0, 4, 8],
      ["Вера", "none", 0, 0, 0],
    ],
  );
});

Deno.test("panel: next lesson and the lesson to mark held", () => {
  const f = sketch();
  const byAlias = new Map(rows(f).map((r) => [r.alias, r]));
  assertEquals(byAlias.get("Пётр")?.next, ms(NOW + 10 * MINUTE));
  assertEquals(byAlias.get("Пётр")?.toHold, lesson(f.petrNow));
  assertEquals(byAlias.get("Нина")?.next, ms(NOW + DAY));
  assertEquals(byAlias.get("Нина")?.toHold, null);
  assertEquals(byAlias.get("Оля")?.next, null);
  assertEquals(byAlias.get("Оля")?.client, client(5));
});

Deno.test("panel: status by lessons left, at the threshold and around it", () => {
  const cases: ReadonlyArray<readonly [number, string]> = [
    [0, "ended"],
    [1, "low"],
    [2, "low"],
    [3, "ok"],
  ];
  for (const [left, status] of cases) {
    const f = fixture();
    f.j.client(1, "Лань");
    f.j.block(1, 1, 5, T0);
    f.j.paid(1, 1, 1, 5);
    f.attend(1, 5 - left);
    assertEquals(only(f).status, status, `${left} left`);
    assertEquals(only(f).remaining, left, `${left} left`);
  }
});

Deno.test("panel: the threshold is an option", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 5, T0);
  f.j.paid(1, 1, 1, 5);
  f.attend(1, 2);
  const s = fold(f.j.events);
  assertEquals(panelRows(s, ms(NOW), { ...PANEL_DEFAULTS, low: 3 })[0]?.status, "low");
  assertEquals(panelRows(s, ms(NOW), { ...PANEL_DEFAULTS, low: 2 })[0]?.status, "ok");
});

Deno.test("panel: debt is attended minus paid per block, summed, and outranks the rest", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  // Block 1: 2 attended, 1 paid → debt 1. Block 2: 2 attended, 0 paid → debt 2.
  // Block 3: prepaid 5, nothing attended: a prepayment does not cancel a debt.
  f.j.block(1, 1, 2, T0);
  f.j.block(2, 1, 4, T0);
  f.j.block(3, 1, 5, T0);
  f.j.paid(1, 1, 1, 1);
  f.j.paid(2, 1, 3, 5);
  f.attend(1, 4);
  const r = only(f);
  assertEquals([r.status, r.debt, r.remaining, r.purchased], ["overdue", 3, 7, 9]);
});

Deno.test("panel: the debt in money is for the lessons owed inside the blocks", () => {
  const f = fixture();
  f.j.client(1, "owes");
  f.j.block(1, 1, 3, T0, { price: 1_000_000 });
  f.j.block(2, 1, 2, T0, { price: 500_000 });
  f.j.paid(1, 1, 1, 1, { amount: 1 });
  // 2 of block 1, 2 of block 2 and one no block took: that one has no price.
  f.attend(1, 6);
  f.j.client(2, "past the blocks");
  f.attend(2, 1);
  f.j.client(3, "free");
  f.j.block(3, 3, 5, T0, { price: 0 });
  f.attend(3, 1);
  f.j.client(4, "paid");
  f.j.block(4, 4, 5, T0, { price: 500_000 });
  f.j.paid(4, 4, 4, 5);
  f.attend(4, 1);
  const byAlias = new Map(rows(f).map((r) => [r.alias, [r.debt, r.debtMoney]]));
  assertEquals(
    [...byAlias.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    [
      ["free", [1, 0]],
      ["owes", [5, 1_166_700]],
      ["paid", [0, null]],
      ["past the blocks", [1, null]],
    ],
  );
});

Deno.test("panel: no price the boundary takes breaks it, however large", () => {
  const taken: string[] = [];
  for (const typed of ["90 071 992 547 409,91", "1 000 000 000,01", "1 000 000 000"]) {
    const price = parseMoney(typed);
    if (!price.ok) {
      continue;
    }
    const f = fixture();
    f.j.client(1, "Лань");
    for (let n = 1; n <= 50; n++) {
      f.j.block(n, 1, 1, T0, { price: price.value });
    }
    f.attend(1, 50);
    if (f.j.events.every((e) => decodeEvent(e).ok)) {
      taken.push(typed);
      assertEquals(only(f).debtMoney, 50 * price.value, typed);
    }
  }
  assertEquals(taken, ["1 000 000 000"]);
});

Deno.test("panel: a debt beyond the money range is a program error", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 1, T0, { price: Number.MAX_SAFE_INTEGER });
  f.j.block(2, 1, 1, T0, { price: Number.MAX_SAFE_INTEGER });
  f.attend(1, 2);
  assertThrows(() => rows(f));
});

Deno.test("panel: a debt of one lesson already counts", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 5, T0);
  f.attend(1, 1);
  assertEquals([only(f, T0 + 2 * HOUR).status, only(f).debt], ["debt", 1]);
});

Deno.test("panel: a debt younger than the overdue age is yellow, from that age on red", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 5, T0);
  // Completed at T0 + 1 h (the moment of the event, not the lesson's start).
  f.j.lesson(1, 1, T0 + DAY);
  f.j.completed(1, { at: T0 + HOUR });
  const since = T0 + HOUR;
  const age = PANEL_DEFAULTS.overdueAfter;
  assertEquals(age, 7 * DAY);
  assertEquals(only(f, since + age - 1).status, "debt");
  assertEquals(only(f, since + age).status, "overdue");
  assertEquals(only(f, since + age).debtSince, ms(since));
  const s = fold(f.j.events);
  const custom = { ...PANEL_DEFAULTS, overdueAfter: DAY };
  assertEquals(panelRows(s, ms(since + DAY), custom)[0]?.status, "overdue");
  assertEquals(panelRows(s, ms(since + DAY - 1), custom)[0]?.status, "debt");
});

Deno.test("panel: the debt is as old as its oldest unpaid completion", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  // Block 1: three attended, one paid → unpaid from its second completion.
  f.j.block(1, 1, 3, T0);
  f.j.paid(1, 1, 1, 1);
  // Written 1, 2, 3; completed 3, 1, 2.
  f.j.lesson(1, 1, T0);
  f.j.lesson(2, 1, T0);
  f.j.lesson(3, 1, T0);
  f.j.completed(3, { at: T0 + DAY });
  f.j.completed(1, { at: T0 + 2 * DAY });
  f.j.completed(2, { at: T0 + 3 * DAY });
  const r = only(f, T0 + 4 * DAY);
  assertEquals([r.debt, r.debtSince], [2, ms(T0 + 2 * DAY)]);
});

Deno.test("panel: a block's unpaid completion is older debt than an uncharged one", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 1, T0);
  f.j.lesson(1, 1, T0);
  f.j.lesson(2, 1, T0);
  f.j.completed(1, { at: T0 + DAY });
  f.j.completed(2, { at: T0 + 2 * DAY });
  const r = only(f, T0 + 3 * DAY);
  assertEquals([r.debt, r.debtSince], [2, ms(T0 + DAY)]);
});

Deno.test("panel: an uncharged completion is older debt than a later block's", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 1, T0);
  f.j.lesson(1, 1, T0);
  f.j.completed(1, { at: T0 + DAY });
  f.j.paid(1, 1, 1, 1);
  f.j.lesson(2, 1, T0);
  f.j.completed(2, { at: T0 + 2 * DAY });
  f.j.block(2, 1, 5, T0 + 3 * DAY, { at: T0 + 3 * DAY });
  f.j.lesson(3, 1, T0);
  f.j.completed(3, { at: T0 + 4 * DAY });
  // Lesson 2 went to block 2 when it was sold; block 2 has two unpaid.
  const r = only(f, T0 + 5 * DAY);
  assertEquals([r.debt, r.debtSince], [2, ms(T0 + 2 * DAY)]);
});

Deno.test("panel: no debt, no debt moment", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 5, T0);
  f.j.paid(1, 1, 1, 5);
  f.attend(1, 2);
  assertEquals(only(f).debtSince, null);
});

Deno.test("panel: a trial lesson then a paid block: no debt; one more lesson than bought: debt", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.attend(1, 1);
  f.j.block(1, 1, 2, T0);
  f.j.paid(1, 1, 1, 2);
  assertEquals([only(f).debt, only(f).remaining], [0, 1]);
  f.attend(1, 2);
  assertEquals([only(f).debt, only(f).remaining, only(f).status], [1, 0, "uncharged"]);
});

Deno.test("panel: lessons left and bought sum the blocks with lessons left", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 3, T0);
  f.j.block(2, 1, 8, T0);
  f.j.block(3, 1, 5, T0);
  f.j.paid(1, 1, 1, 3);
  f.j.paid(2, 1, 2, 8);
  f.j.paid(3, 1, 3, 5);
  f.attend(1, 4);
  const r = only(f);
  assertEquals([r.status, r.remaining, r.purchased], ["ok", 12, 13]);
  // The threshold looks at the sum too, not at one block.
  f.attend(1, 6);
  f.j.block(4, 1, 2, T0 + DAY);
  f.j.paid(4, 1, 4, 2);
  f.attend(1, 4);
  const later = only(f);
  assertEquals([later.status, later.remaining, later.ordinaryLeft], ["ok", 4, 4]);
});

Deno.test("panel: a client without blocks has no status and nothing to count", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.plan(1, NOW + DAY);
  const r = only(f);
  assertEquals([r.status, r.debt, r.remaining, r.purchased], ["none", 0, 0, 0]);
});

Deno.test("panel: lessons taken without a block are owed", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.attend(1, 2);
  f.j.client(2, "Лев");
  const [r, other] = rows(f);
  assertEquals(
    [r?.alias, r?.status, r?.debt, r?.uncharged, r?.remaining, r?.purchased],
    ["Лань", "uncharged", 2, 2, 0, 0],
  );
  assertEquals(r?.debtSince, ms(T0 + MINUTE * 3));
  assertEquals([other?.alias, other?.status, other?.debt], ["Лев", "none", 0]);
});

Deno.test("panel: a lesson past the paid blocks is owed to a new block, red however young", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 2, T0);
  f.j.paid(1, 1, 1, 2);
  f.attend(1, 2);
  const young = T0 + DAY;
  assertEquals(
    [only(f, young).status, only(f, young).debt, only(f, young).uncharged],
    ["ended", 0, 0],
  );
  f.attend(1, 1);
  const r = only(f, young);
  assertEquals([r.status, r.debt, r.uncharged, r.remaining], ["uncharged", 1, 1, 0]);
});

Deno.test("panel: unpaid lessons in a block and lessons past it are both owed, apart", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 2, T0);
  f.attend(1, 3);
  const r = only(f, T0 + DAY);
  assertEquals([r.status, r.debt, r.uncharged], ["uncharged", 3, 1]);
});

Deno.test("panel: lessons owed to a new block are red, before a yellow debt with a nearer lesson", () => {
  const f = fixture();
  f.j.client(1, "debt");
  f.j.block(1, 1, 5, T0);
  f.attend(1, 1);
  f.j.client(2, "uncharged");
  f.attend(2, 1);
  const young = T0 + DAY;
  f.plan(1, young + HOUR);
  f.plan(2, young + 2 * DAY);
  assertEquals(
    rows(f, young).map((r) => [r.alias, r.status]),
    [
      ["uncharged", "uncharged"],
      ["debt", "debt"],
    ],
  );
});

Deno.test("panel: next is the earliest planned lesson from now on", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.plan(1, NOW - HOUR);
  f.plan(1, NOW + 3 * DAY);
  f.plan(1, NOW + DAY);
  const done = f.plan(1, NOW + HOUR);
  f.j.completed(done);
  assertEquals(only(f).next, ms(NOW + DAY));
  assertEquals(rows(f, NOW + DAY)[0]?.next, ms(NOW + DAY));
});

Deno.test("panel: the hold window is 30 minutes ahead and 24 hours back, edges included", () => {
  assertEquals([PANEL_DEFAULTS.holdAhead, PANEL_DEFAULTS.holdBehind], [30 * MINUTE, DAY]);
  const ahead = fixture();
  ahead.j.client(1, "Лань");
  const edge = ahead.plan(1, NOW + PANEL_DEFAULTS.holdAhead);
  assertEquals(only(ahead).toHold, lesson(edge));
  assertEquals(rows(ahead, NOW - 1)[0]?.toHold, null);
  const behind = fixture();
  behind.j.client(1, "Лань");
  const back = behind.plan(1, NOW - PANEL_DEFAULTS.holdBehind);
  assertEquals(only(behind).toHold, lesson(back));
  assertEquals(rows(behind, NOW + 1)[0]?.toHold, null);
});

Deno.test("panel: the lesson to mark held is the planned one nearest to now", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.plan(1, NOW - 3 * HOUR);
  const near = f.plan(1, NOW - 20 * MINUTE);
  f.plan(1, NOW + 25 * MINUTE);
  const done = f.plan(1, NOW - MINUTE);
  f.j.completed(done);
  assertEquals(only(f).toHold, lesson(near));
  // From a later now the lesson ahead is the nearest.
  assertEquals(rows(f, NOW + 10 * MINUTE)[0]?.toHold, lesson(near + 1));
});

Deno.test("panel: lessons as near to now are taken by start, then by id", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.plan(1, NOW + 10 * MINUTE);
  const before = f.plan(1, NOW - 10 * MINUTE);
  assertEquals(only(f).toHold, lesson(before));
  const g = fixture();
  g.j.client(1, "Лань");
  // Lesson 2 is written first; lesson 1 has the lower id.
  g.j.lesson(2, 1, NOW);
  g.j.lesson(1, 1, NOW);
  g.j.lesson(3, 1, NOW);
  assertEquals(only(g).toHold, lesson(1));
});

Deno.test("panel: in one group, the nearest next lesson first, then no lesson, then by id", () => {
  const f = fixture();
  for (const c of [4, 3, 2, 1]) {
    f.j.client(c, `c${c}`);
  }
  f.plan(3, NOW + 2 * DAY);
  f.plan(4, NOW + DAY);
  assertEquals(
    rows(f).map((r) => r.alias),
    ["c4", "c3", "c1", "c2"],
  );
});

Deno.test("panel: groups go red, yellow, green, then without blocks", () => {
  const f = fixture();
  f.j.client(1, "none");
  f.j.client(2, "ok");
  f.j.block(2, 2, 8, T0);
  f.j.paid(2, 2, 2, 8);
  f.j.client(3, "low");
  f.j.block(3, 3, 2, T0);
  f.j.paid(3, 3, 3, 2);
  f.j.client(4, "debt");
  f.j.block(4, 4, 8, T0);
  f.attend(4, 1);
  f.j.client(5, "ended");
  f.j.block(5, 5, 2, T0);
  f.j.paid(5, 5, 5, 2);
  f.attend(5, 2);
  // The later groups have the nearer lessons: the group comes first.
  f.plan(1, NOW);
  f.plan(2, NOW + MINUTE);
  f.plan(3, NOW + 2 * MINUTE);
  f.plan(4, NOW + 3 * DAY);
  assertEquals(
    rows(f).map((r) => r.alias),
    ["debt", "ended", "low", "ok", "none"],
  );
});

Deno.test("filter: all keeps every row, due keeps few lessons left, debt keeps debtors", () => {
  const r = rows(sketch());
  const aliases = (f: "all" | "due" | "debt") => filterRows(r, f).map((x) => x.alias);
  assertEquals(aliases("all"), ["Пётр", "Игорь", "Нина", "Кира", "Оля", "Вера"]);
  assertEquals(aliases("due"), ["Пётр", "Игорь", "Нина", "Кира"]);
  assertEquals(aliases("debt"), ["Игорь"]);
});

Deno.test("filter: due is the threshold, not below it", () => {
  const f = fixture();
  f.j.client(1, "two");
  f.j.block(1, 1, 4, T0);
  f.j.paid(1, 1, 1, 4);
  f.attend(1, 2);
  f.j.client(2, "three");
  f.j.block(2, 2, 3, T0);
  f.j.paid(2, 2, 2, 3);
  const r = rows(f);
  assertEquals(
    filterRows(r, "due").map((x) => x.alias),
    ["two"],
  );
});

Deno.test("filter: due follows the threshold it is given", () => {
  const f = fixture();
  f.j.client(1, "three");
  f.j.block(1, 1, 3, T0);
  f.j.paid(1, 1, 1, 3);
  f.j.client(2, "one");
  f.j.block(2, 2, 2, T0);
  f.j.paid(2, 2, 2, 2);
  f.attend(2, 1);
  const r = rows(f);
  assertEquals(
    filterRows(r, "due", { ...PANEL_DEFAULTS, low: 3 }).map((x) => x.alias),
    ["one", "three"],
  );
  assertEquals(
    filterRows(r, "due", { ...PANEL_DEFAULTS, low: 0 }).map((x) => x.alias),
    [],
  );
});

// One-off lessons, blocks of one. `held`: the
// lesson took place; `paid`: it is paid.
type OneOff = { readonly held: boolean; readonly paid: boolean };
const HELD: OneOff = { held: true, paid: true };
const OWED: OneOff = { held: true, paid: false };
const WAITING: OneOff = { held: false, paid: true };
const UNPAID: OneOff = { held: false, paid: false };

// A client with the one-off lessons and, unless null, a paid block of five
// with `left` lessons left: [status, kept by «Заканчивается», lessons owed].
function withOneOffs(
  left: number | null,
  ...oneOffs: readonly OneOff[]
): readonly [string, boolean, number] {
  const f = fixture();
  f.j.client(1, "Лань");
  // The held ones are the oldest blocks and the waiting ones the newest, so
  // FIFO charges them so.
  oneOffs.forEach((o, i) => {
    f.j.block(i + 1, 1, 1, o.held ? T0 : T0 + 2 * DAY);
    if (o.paid) {
      f.j.paid(i + 1, 1, i + 1, 1);
    }
  });
  if (left !== null) {
    f.j.block(50, 1, 5, T0 + DAY);
    f.j.paid(50, 1, 50, 5);
  }
  f.attend(1, oneOffs.filter((o) => o.held).length + (left === null ? 0 : 5 - left));
  const r = only(f);
  return [r.status, filterRows([r], "due").length === 1, r.debt];
}

Deno.test("one-off: alone, it neither ends nor runs low", () => {
  assertEquals(withOneOffs(null, HELD), ["none", false, 0]);
  assertEquals(withOneOffs(null, HELD, HELD), ["none", false, 0]);
  assertEquals(withOneOffs(null, WAITING), ["ok", false, 0]);
  assertEquals(withOneOffs(null, UNPAID), ["ok", false, 0]);
  assertEquals(withOneOffs(null, HELD, WAITING), ["ok", false, 0]);
  assertEquals(withOneOffs(null, OWED), ["overdue", false, 1]);
  assertEquals(withOneOffs(null, OWED, HELD, WAITING), ["overdue", false, 1]);
});

Deno.test("one-off: with a block, the block decides", () => {
  const byBlock: readonly (readonly [number, string, boolean])[] = [
    [0, "ended", true],
    [1, "low", true],
    [2, "low", true],
    [3, "ok", false],
  ];
  for (const [left, status, isDue] of byBlock) {
    for (const oneOffs of [[HELD], [WAITING], [UNPAID], [HELD, WAITING, UNPAID]]) {
      const name = `${left} left, ${JSON.stringify(oneOffs)}`;
      assertEquals(withOneOffs(left, ...oneOffs), [status, isDue, 0], name);
    }
    assertEquals(withOneOffs(left, OWED), ["overdue", isDue, 1], `${left} left, owed`);
  }
});

Deno.test("one-off: an unpaid one taken is a debt like any other, by its age and price", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 1, T0, { price: 200_000 });
  f.attend(1, 1);
  const r = only(f, T0 + DAY);
  assertEquals([r.status, r.debt, r.debtMoney], ["debt", 1, 200_000]);
  assertEquals(
    filterRows([r], "debt").map((x) => x.alias),
    ["Лань"],
  );
});

Deno.test("one-off: the lessons left count it, the threshold does not", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 2, T0);
  f.j.paid(1, 1, 1, 2);
  f.j.block(2, 1, 1, T0);
  f.j.paid(2, 1, 2, 1);
  const r = only(f);
  assertEquals([r.status, r.remaining, r.purchased, r.ordinaryLeft], ["low", 3, 3, 2]);
});

Deno.test("one-off: a lesson past it needs a new block, as past any block", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 1, T0);
  f.j.paid(1, 1, 1, 1);
  f.attend(1, 2);
  f.j.client(2, "Лев");
  f.attend(2, 1);
  assertEquals(
    filterRows(rows(f), "due").map((r) => [r.alias, r.status]),
    [
      ["Лань", "uncharged"],
      ["Лев", "uncharged"],
    ],
  );
});

Deno.test("parseFilter: the three filters and nothing else", () => {
  assertEquals(parseFilter("all"), "all");
  assertEquals(parseFilter("due"), "due");
  assertEquals(parseFilter("debt"), "debt");
  assertEquals(parseFilter("Debt"), null);
  assertEquals(parseFilter(""), null);
  assertEquals(parseFilter("toString"), null);
});

// The search: a substring of the alias, case ignored, «ё» as «е».
const SEARCH_ALIASES: readonly string[] = [
  "Мощный лев",
  "Грациозная лань",
  "Ёжик в тумане",
  "Лёва",
  "Быстрая лиса",
];
const SEARCH_ROWS = SEARCH_ALIASES.map((alias) => ({ alias }));

function found(query: string): readonly string[] {
  return searchRows(SEARCH_ROWS, query).map((r) => r.alias);
}

Deno.test("search: a substring anywhere in the alias, in the input order", () => {
  assertEquals(found("ла"), ["Грациозная лань"]);
  assertEquals(found("л"), ["Мощный лев", "Грациозная лань", "Лёва", "Быстрая лиса"]);
  assertEquals(found("ный л"), ["Мощный лев"]);
  assertEquals(found("кот"), []);
});

Deno.test("search: the case does not matter", () => {
  assertEquals(found("МОЩ"), ["Мощный лев"]);
  assertEquals(found("ЛИСА"), ["Быстрая лиса"]);
  assertEquals(found("лёва"), ["Лёва"]);
});

Deno.test("search: «ё» and «е» are one letter, everywhere in the alias", () => {
  assertEquals(found("ёж"), ["Ёжик в тумане"]);
  assertEquals(found("еж"), ["Ёжик в тумане"]);
  assertEquals(found("ЁЖ"), ["Ёжик в тумане"]);
  assertEquals(found("лев"), ["Мощный лев", "Лёва"]);
  assertEquals(found("лёв"), ["Мощный лев", "Лёва"]);
  assertEquals(
    searchRows([{ alias: "Пёстрый ёрш" }], "ерш").map((r) => r.alias),
    ["Пёстрый ёрш"],
  );
  assertEquals(
    searchRows([{ alias: "Пестрый ерш" }], "пёстрый ёрш").map((r) => r.alias),
    ["Пестрый ерш"],
  );
});

Deno.test("search: «й» is not «и», the edges are trimmed, an empty query keeps all", () => {
  assertEquals(found("мощныи"), []);
  assertEquals(found("  лиса "), ["Быстрая лиса"]);
  assertEquals(found(""), SEARCH_ALIASES);
  assertEquals(found("   "), SEARCH_ALIASES);
});

// The client asked for the undo where the mark is made (the show, 2026-12-26).
Deno.test("a held lesson of the last day can be unmarked, unless another waits to be marked", () => {
  const f = fixture();
  f.j.client(1, "Лев");
  f.j.block(1, 1, 8, T0);
  const today = f.plan(1, NOW - HOUR);
  assertEquals(only(f).held, null, "nothing held yet");
  f.j.completed(today);
  const mark = fold(f.j.events).lessons.get(lesson(today))?.completion ?? null;
  assertEquals(mark === null, false);
  assertEquals(only(f).toHold, null);
  assertEquals(only(f).held, mark, "the mark a void names");
  assertEquals(rows(f, NOW + 2 * DAY)[0]?.held, null, "an older one: in the card");
  const next = f.plan(1, NOW + MINUTE);
  assertEquals(only(f).toHold, lesson(next), "the one to mark goes first");
  assertEquals(only(f).held, null);
});

Deno.test("awaiting: lessons not paid yet and no debt; owed ones are a debt, a free block waits for nothing", () => {
  const f = fixture();
  f.j.client(1, "Тукан");
  f.j.block(1, 1, 5, T0, { price: 500_000 });
  assertEquals([only(f).status, only(f).debt, only(f).awaiting], ["ok", 0, 500_000]);
  f.attend(1, 1);
  assertEquals([only(f).debt, only(f).awaiting], [1, null], "taken and not paid: a debt");
  f.j.paid(1, 1, 1, 5, { amount: 500_000 });
  assertEquals([only(f).status, only(f).awaiting], ["ok", null], "paid whole");
  const g = fixture();
  g.j.client(1, "Даром");
  g.j.block(1, 1, 5, T0);
  assertEquals(only(g).awaiting, null);
});

Deno.test("panel: a client in the archive is out of the rows, whatever it owes, and in the archive's", () => {
  const f = fixture();
  f.j.client(1, "Лань");
  f.j.block(1, 1, 4, T0);
  f.attend(1, 2);
  f.plan(1, NOW + DAY);
  f.j.client(2, "Лев");
  f.j.clientChanged(1, "archived");
  const s = () => fold(f.j.events);
  assertEquals(
    rows(f).map((r) => r.alias),
    ["Лев"],
  );
  const [row, ...rest] = archivedRows(s(), ms(NOW));
  assertEquals([row?.alias, row?.debt, row?.next, rest.length], ["Лань", 2, null, 0]);
  f.j.clientChanged(1, "active");
  assertEquals(
    rows(f).map((r) => [r.alias, r.next]),
    [
      ["Лань", ms(NOW + DAY)],
      ["Лев", null],
    ],
  );
  assertEquals(archivedRows(s(), ms(NOW)), []);
});
