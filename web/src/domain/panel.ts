// The clients panel («Клиенты») from the folded state: one row per client,
// most urgent first. The row carries numbers and
// moments; words, dates and colours are the shell's.
import { isArchived, isTakenOff } from "./archive.ts";
import { debtMoney, owedLessons, unchargedLessons, unpaidMoney } from "./debt.ts";
import type { BlockState, ClientState, State } from "./fold.ts";
import type { BlockId, ClientId, EventId, LessonId } from "./ids.brand.ts";
import type { Money } from "./money.brand.ts";
import type { Time } from "./time.brand.ts";

// uncharged — the client took lessons no block covers: only a new block
// settles them, so the row is red however young the debt; overdue — the
// client owes lessons inside the blocks (attended > paid) and the debt is
// `overdueAfter` old or older (red); debt — owes inside the blocks, the debt
// is younger (yellow). Without debt the ordinary blocks decide, those of more
// than one lesson: ended — every one is used up; low — lessons left there at
// or below the threshold; ok — more left. A one-off lesson, a block of one,
// never ends or runs low: without ordinary blocks a client with one still to
// come is ok, and none is a client with no block or only used-up one-offs.
// Provisional rule («пока так»): a payment pays a block, so it settles only
// the debt inside the blocks; the split may change with the payment flow.
export type PanelStatus = "uncharged" | "overdue" | "debt" | "ended" | "low" | "ok" | "none";

// The filter menu: «Все», «Заканчивается», «Долг».
export type PanelFilter = "all" | "due" | "debt";

export type PanelRow = {
  readonly client: ClientId;
  readonly alias: string;
  readonly status: PanelStatus;
  // Lessons owed: Σ max(0, attended − paid) over the client's blocks, plus
  // the completions no block took.
  readonly debt: number;
  // The part of `debt` no block took: the completions only a new block settles.
  readonly uncharged: number;
  // The money for the lessons owed inside the blocks, about (debtMoney); the
  // `uncharged` ones have no price. Null when nothing is owed there.
  readonly debtMoney: Money | null;
  // The moment of the oldest unpaid completion; null without debt.
  readonly debtSince: Time | null;
  // Lessons left: Σ (purchased − attended) over the client's blocks, one-off
  // lessons too.
  readonly remaining: number;
  // The same over the ordinary blocks only, what the threshold looks at; null
  // when the client has none.
  readonly ordinaryLeft: number | null;
  // Lessons bought in the blocks that still have lessons left.
  readonly purchased: number;
  // Start of the earliest planned lesson from now on.
  readonly next: Time | null;
  // The lesson «Состоялось» marks: the planned one nearest to now that
  // starts within [now − holdBehind, now + holdAhead]; null hides the action.
  readonly toHold: LessonId | null;
  // The mark that can be taken off in the row: the completion of the held
  // lesson nearest to now in the same window. Null while another lesson waits
  // to be marked: the row has one place for the two.
  readonly held: EventId | null;
  // The money still to come for lessons not paid yet, by a client who owes
  // nothing: a debt is only for lessons taken (the master, 2026-12-26). Null
  // when nothing is to come.
  readonly awaiting: Money | null;
};

// low: the yellow threshold «два занятия или меньше», a master's
// setting later. holdAhead: a lesson starting this soon can be marked held;
// 30 minutes.
// holdBehind: a lesson that started this long ago still can (provisional,
// the spec is silent: 24 hours). overdueAfter: a debt this old turns red
// (a debt younger than N days; provisional N = 7 days, a master's
// setting later).
export type PanelOptions = {
  readonly low: number;
  readonly holdAhead: number;
  readonly holdBehind: number;
  readonly overdueAfter: number;
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const PANEL_DEFAULTS: PanelOptions = {
  low: 2,
  holdAhead: 30 * MINUTE,
  holdBehind: DAY,
  overdueAfter: 7 * DAY,
};

const GROUP: Readonly<Record<PanelStatus, number>> = {
  uncharged: 0,
  overdue: 0,
  ended: 0,
  debt: 1,
  low: 1,
  ok: 2,
  none: 3,
};

function statusOf(
  uncharged: number,
  debtAge: number | null,
  remaining: number,
  ordinaryLeft: number | null,
  options: PanelOptions,
): PanelStatus {
  if (uncharged > 0) {
    return "uncharged";
  }
  if (debtAge !== null) {
    return debtAge >= options.overdueAfter ? "overdue" : "debt";
  }
  if (ordinaryLeft === null) {
    return remaining > 0 ? "ok" : "none";
  }
  if (ordinaryLeft === 0) {
    return "ended";
  }
  return ordinaryLeft <= options.low ? "low" : "ok";
}

// Red, yellow, green, then clients without blocks; in a
// group the nearest next lesson first, rows without one after; the id keeps
// the order the same on every device. The alphabet is not used.
function byUrgency(a: PanelRow, b: PanelRow): number {
  const group = GROUP[a.status] - GROUP[b.status];
  if (group !== 0) {
    return group;
  }
  if (a.next !== b.next) {
    if (a.next === null) {
      return 1;
    }
    if (b.next === null) {
      return -1;
    }
    return a.next - b.next;
  }
  if (a.client === b.client) {
    return 0;
  }
  return a.client < b.client ? -1 : 1;
}

// The oldest of two moments, null being none.
function older(a: Time | null, b: Time | null): Time | null {
  if (a === null) {
    return b;
  }
  return b === null || a <= b ? a : b;
}

// The moment of the oldest unpaid completion of the client. Payments cover a
// block's completions oldest first, so a block with `paid` < `attended` is
// unpaid from its (paid + 1)-th completion on; completions no block took are
// all unpaid. This is the debt Σ max(0, attended − paid) + uncharged, dated.
function debtSince(s: State, client: ClientId): Time | null {
  const charged = new Map<BlockId, Time[]>();
  let since: Time | null = null;
  for (const l of s.lessons.values()) {
    if (l.client !== client || l.completedAt === null) {
      continue;
    }
    if (l.block === null) {
      since = older(since, l.completedAt);
      continue;
    }
    const list = charged.get(l.block);
    if (list === undefined) {
      charged.set(l.block, [l.completedAt]);
    } else {
      list.push(l.completedAt);
    }
  }
  for (const b of s.blocks.values()) {
    const moments = charged.get(b.id);
    if (moments !== undefined) {
      // Undefined when the block's completions are all paid.
      since = older(since, moments.sort((x, y) => x - y)[b.paid] ?? null);
    }
  }
  return since;
}

// The planned lesson nearest to now within the hold window; as near: the
// earlier start, then the lower id.
function nearer(
  a: { readonly id: LessonId; readonly at: Time },
  b: { readonly id: LessonId; readonly at: Time } | null,
  now: Time,
): boolean {
  if (b === null) {
    return true;
  }
  const da = Math.abs(a.at - now);
  const db = Math.abs(b.at - now);
  if (da !== db) {
    return da < db;
  }
  if (a.at !== b.at) {
    return a.at < b.at;
  }
  return a.id < b.id;
}

// The row of one client, in the archive too: the card's summary.
export function clientRow(
  s: State,
  c: ClientState,
  now: Time,
  options: PanelOptions = PANEL_DEFAULTS,
): PanelRow {
  const blocks: BlockState[] = [];
  const uncharged = unchargedLessons(s, c.id);
  let debt = uncharged;
  let remaining = 0;
  let ordinaryLeft: number | null = null;
  let purchased = 0;
  for (const b of s.blocks.values()) {
    if (b.client !== c.id) {
      continue;
    }
    blocks.push(b);
    debt += owedLessons(b);
    const left = b.purchased - b.attended;
    remaining += left;
    if (b.purchased > 1) {
      ordinaryLeft = (ordinaryLeft ?? 0) + left;
    }
    if (left > 0) {
      purchased += b.purchased;
    }
  }
  let next: Time | null = null;
  let toHold: { readonly id: LessonId; readonly at: Time } | null = null;
  let held: { readonly id: LessonId; readonly at: Time } | null = null;
  let mark: EventId | null = null;
  for (const l of s.lessons.values()) {
    if (l.client !== c.id) {
      continue;
    }
    const isPlanned = l.status === "planned";
    if (
      isPlanned &&
      !isTakenOff(c, l.startsAt, now) &&
      l.startsAt >= now &&
      (next === null || l.startsAt < next)
    ) {
      next = l.startsAt;
    }
    const candidate = { id: l.id, at: l.startsAt };
    if (
      l.startsAt >= now - options.holdBehind &&
      l.startsAt <= now + options.holdAhead &&
      nearer(candidate, isPlanned ? toHold : held, now)
    ) {
      if (isPlanned) {
        toHold = candidate;
      } else {
        held = candidate;
        mark = l.completion;
      }
    }
  }
  const since = debtSince(s, c.id);
  const inMoney = debtMoney(blocks);
  if (!inMoney.ok) {
    // The debt is at most the sum of the prices, none over MAX_SUM, so this
    // needs some 90 000 of the dearest blocks: as for payments in the fold,
    // a program error.
    throw new Error(`clientRow: the debt of client ${c.id} is out of range`);
  }
  const unpaid = unpaidMoney(blocks);
  if (!unpaid.ok) {
    throw new Error(`clientRow: the unpaid sum of client ${c.id} is out of range`);
  }
  return {
    client: c.id,
    alias: c.alias,
    status: statusOf(
      uncharged,
      since === null ? null : now - since,
      remaining,
      ordinaryLeft,
      options,
    ),
    debt,
    uncharged,
    debtMoney: inMoney.value,
    debtSince: since,
    remaining,
    ordinaryLeft,
    purchased,
    next,
    toHold: toHold === null ? null : toHold.id,
    held: toHold === null ? mark : null,
    awaiting: debt === 0 && unpaid.value !== null && unpaid.value > 0 ? unpaid.value : null,
  };
}

// The clients in work: none of the archive.
export function panelRows(
  s: State,
  now: Time,
  options: PanelOptions = PANEL_DEFAULTS,
): readonly PanelRow[] {
  return [...s.clients.values()]
    .filter((c) => !isArchived(c))
    .map((c) => clientRow(s, c, now, options))
    .sort(byUrgency);
}

// The clients in the archive, in the same order.
export function archivedRows(
  s: State,
  now: Time,
  options: PanelOptions = PANEL_DEFAULTS,
): readonly PanelRow[] {
  return [...s.clients.values()]
    .filter(isArchived)
    .map((c) => clientRow(s, c, now, options))
    .sort(byUrgency);
}

// due («Заканчивается»): a client with ordinary blocks and lessons left there
// at or below the threshold, used up included, or with lessons only a new
// block settles; one-off lessons alone bring nobody here; debt («Долг»): a client who owes lessons.
export function filterRows(
  rows: readonly PanelRow[],
  filter: PanelFilter,
  options: PanelOptions = PANEL_DEFAULTS,
): readonly PanelRow[] {
  switch (filter) {
    case "all":
      return rows;
    case "due":
      return rows.filter(
        (r) => r.uncharged > 0 || (r.ordinaryLeft !== null && r.ordinaryLeft <= options.low),
      );
    case "debt":
      return rows.filter((r) => r.debt > 0);
    default: {
      const unknown: never = filter;
      throw new Error(`filterRows: unknown filter ${String(unknown)}`);
    }
  }
}

export function parseFilter(raw: string): PanelFilter | null {
  switch (raw) {
    case "all":
    case "due":
    case "debt":
      return raw;
    default:
      return null;
  }
}

// The search of the panel: a row matches when its alias contains the query as a substring
// at any position. The case is ignored and «ё» counts as «е» on both sides;
// the query's edges are trimmed, an empty query keeps every row. The order of
// the rows stays as it is (the panel is sorted by urgency, not by alphabet).
export function searchRows<R extends { readonly alias: string }>(
  rows: readonly R[],
  query: string,
): readonly R[] {
  const needle = query.trim().toLowerCase().replaceAll("ё", "е");
  if (needle === "") {
    return rows;
  }
  return rows.filter((r) => r.alias.toLowerCase().replaceAll("ё", "е").includes(needle));
}
