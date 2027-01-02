// The clients panel («Клиенты») on the journal: reads the events through the
// store port, folds them, builds the bind view of the rows and handles the
// panel's actions. Words come from the catalog in the markup; the view
// carries only names, numbers, formatted moments and flags.
import type { Action, ActionContext } from "../bind/bind.ts";
import type { State } from "../domain/fold.ts";
import type { DeviceId, EventId, PaymentId } from "../domain/ids.brand.ts";
import type { PaymentChanged } from "../domain/journal.ts";
import {
  archivedRows,
  filterRows,
  PANEL_DEFAULTS,
  type PanelFilter,
  type PanelOptions,
  type PanelRow,
  panelRows,
  parseFilter,
  searchRows,
} from "../domain/panel.ts";
import { pendingReceipts } from "../domain/payment.ts";
import type { Time } from "../domain/time.brand.ts";
import { newEnvelope, newEnvelopes } from "./envelope.ts";
import { CURRENCY, formatMoney } from "./money.ts";
import type { Serial } from "./serial.ts";
import { type JournalStore, refusal } from "./store.ts";
import { formatNext, formatPast } from "./when.ts";

// One row of data-list="panel.rows"; `key` is the client id.
export type PanelRowView = {
  readonly key: string;
  readonly alias: string;
  // A debt younger than the overdue age (yellow) and an overdue one (red).
  readonly isDebt: boolean;
  readonly isOverdue: boolean;
  // Lessons no block covers (red, the debt badge too): a new block settles them.
  readonly isUncharged: boolean;
  readonly isEnded: boolean;
  readonly isLow: boolean;
  readonly isOk: boolean;
  readonly debt: number;
  readonly remaining: number;
  readonly purchased: number;
  // Lessons taken in the blocks that still have lessons left.
  readonly attended: number;
  readonly hasNext: boolean;
  readonly next: string;
  readonly canHold: boolean;
  // «Состоялось» is on: the same place of the row takes the mark off.
  readonly isHeld: boolean;
  // Lessons not paid yet, none of them owed.
  readonly isAwaiting: boolean;
  readonly canPay: boolean;
};

// One payment without a receipt in the receipts line; `key` is its id.
export type CheckRowView = {
  readonly key: string;
  readonly alias: string;
  readonly sum: string;
  readonly paidAt: string;
};

// The receipts line above the list: there only while a payment of any day
// waits for its receipt.
export type ChecksView = {
  readonly isShown: boolean;
  readonly count: number;
  readonly rows: readonly CheckRowView[];
};

// One client of the archive; `key` is the client id, as in the list.
export type ArchiveRowView = {
  readonly key: string;
  readonly alias: string;
  readonly hasDebt: boolean;
  readonly debt: number;
};

// The archive under the list: there only while somebody is in it.
export type ArchiveView = {
  readonly isShown: boolean;
  readonly count: number;
  readonly rows: readonly ArchiveRowView[];
};

// Up to this many clients fit in a glance: the panel shows no search and no
// filter.
const GLANCE = 10;

// hasTools: the search and the filter are on the screen. isEmpty: there are no
// clients in work; isEmptyFilter: there are, but the filter and the search keep
// none.
export type PanelView = {
  readonly rows: readonly PanelRowView[];
  readonly checks: ChecksView;
  readonly archive: ArchiveView;
  readonly hasTools: boolean;
  readonly isEmpty: boolean;
  readonly isEmptyFilter: boolean;
};

export type PanelDeps = {
  readonly store: JournalStore;
  // The page's one queue of writes (src/shell/serial.ts).
  readonly writes: Serial;
  readonly now: () => Time;
  readonly newEventId: () => EventId;
  // The device id of the envelope; its events are numbered 1, 2, …
  readonly device: DeviceId;
  readonly locale: string;
  // The device's zone when absent.
  readonly timeZone?: string;
  readonly options?: PanelOptions;
  // A mark was taken off here: the master is told what that means.
  readonly onUnmarked: () => void;
  // A lesson was marked or unmarked here: the other screens draw themselves again.
  readonly onHeld: () => Promise<void>;
  // Puts the search field and the filter menu back to their markup.
  readonly resetTools: () => void;
  readonly show: (view: PanelView) => void;
};

export type PanelScreen = {
  readonly actions: Readonly<
    Record<
      | "markClientHeld"
      | "unmarkClientHeld"
      | "markReceipt"
      | "markAllReceipts"
      | "setFilter"
      | "setQuery",
      Action
    >
  >;
  refresh(): Promise<void>;
};

function rowView(r: PanelRow, now: Time, deps: PanelDeps): PanelRowView {
  return {
    key: r.client,
    alias: r.alias,
    isDebt: r.status === "debt",
    isOverdue: r.status === "overdue",
    isUncharged: r.status === "uncharged",
    isEnded: r.status === "ended",
    isLow: r.status === "low",
    isOk: r.status === "ok",
    debt: r.debt,
    remaining: r.remaining,
    purchased: r.purchased,
    attended: r.purchased - r.remaining,
    hasNext: r.next !== null,
    next: r.next === null ? "" : formatNext(r.next, now, deps.locale, deps.timeZone),
    canHold: r.toHold !== null,
    isHeld: r.held !== null,
    isAwaiting: r.awaiting !== null,
    // Two actions at most: «Состоялось» and «Оплата». One form takes
    // the debt and new lessons both, so «Оплата» is there for every client
    // who owes, has not paid yet, runs short or has no block; a client in
    // order buys more from the card.
    canPay: r.status !== "ok" || r.awaiting !== null,
  };
}

function checksView(s: State, deps: PanelDeps): ChecksView {
  const rows = pendingReceipts(s).map((p) => ({
    key: p.id,
    alias: s.clients.get(p.client)?.alias ?? "",
    sum: formatMoney(p.total, CURRENCY, deps.locale),
    paidAt: formatPast(p.paidAt, deps.locale, deps.timeZone),
  }));
  return { isShown: rows.length > 0, count: rows.length, rows };
}

// By the alphabet: nothing is urgent there, a client is looked for by name.
function archiveView(s: State, now: Time, options: PanelOptions, deps: PanelDeps): ArchiveView {
  const alphabet = new Intl.Collator(deps.locale);
  const rows = archivedRows(s, now, options)
    .map((r) => ({ key: r.client, alias: r.alias, hasDebt: r.debt > 0, debt: r.debt }))
    .sort((a, b) => alphabet.compare(a.alias, b.alias));
  return { isShown: rows.length > 0, count: rows.length, rows };
}

// resetTools of the page: root holds the panel.
export function resetTools(root: ParentNode): void {
  for (const input of root.querySelectorAll<HTMLInputElement>("#panel-tools input")) {
    input.checked = input.defaultChecked;
    input.value = input.defaultValue;
  }
  root.querySelector("#panel-tools details")?.removeAttribute("open");
}

export function panelScreen(deps: PanelDeps): PanelScreen {
  const options = deps.options ?? PANEL_DEFAULTS;
  let filter: PanelFilter = "all";
  let query = "";

  async function rowsNow(): Promise<{
    readonly state: State;
    readonly rows: readonly PanelRow[];
    readonly now: Time;
  }> {
    const state = await deps.store.state();
    const now = deps.now();
    return { state, rows: panelRows(state, now, options), now };
  }

  async function refresh(): Promise<void> {
    const { state, rows, now } = await rowsNow();
    const hasTools = rows.length > GLANCE;
    if (!hasTools) {
      // Hidden, they would keep the list narrow for no visible reason.
      filter = "all";
      query = "";
      deps.resetTools();
    }
    const shown = searchRows(filterRows(rows, filter, options), query).map((r) =>
      rowView(r, now, deps),
    );
    deps.show({
      rows: shown,
      checks: checksView(state, deps),
      archive: archiveView(state, now, options, deps),
      hasTools,
      isEmpty: rows.length === 0,
      isEmptyFilter: rows.length > 0 && shown.length === 0,
    });
  }

  // «Состоялось» in a row: the row's lesson to mark takes place.
  async function markClientHeld(ctx: ActionContext): Promise<void> {
    const key = ctx.key;
    if (key === undefined) {
      throw new Error("markClientHeld: used outside a panel row");
    }
    const marked = await deps.writes(async () => {
      const { rows, now } = await rowsNow();
      const lesson = rows.find((r) => r.client === key)?.toHold ?? null;
      if (lesson === null) {
        // The row changed since it was drawn: nothing to mark any more.
        return false;
      }
      const written = await deps.store.append([
        {
          ...newEnvelope(await deps.store.head(deps.device), now, deps),
          type: "lesson.completed",
          data: { lesson_id: lesson, occurred_at: now },
        },
      ]);
      if (!written.ok) {
        throw new Error(`markClientHeld: ${refusal(written.error)}`);
      }
      return true;
    });
    await refresh();
    if (marked) {
      await deps.onHeld();
    }
  }

  // «Состоялось» once more, in the same place: the mark is voided.
  async function unmarkClientHeld(ctx: ActionContext): Promise<void> {
    const key = ctx.key;
    if (key === undefined) {
      throw new Error("unmarkClientHeld: used outside a panel row");
    }
    const voided = await deps.writes(async () => {
      const { rows, now } = await rowsNow();
      const mark = rows.find((r) => r.client === key)?.held ?? null;
      if (mark === null) {
        // The row changed since it was drawn: no mark to take off any more.
        return false;
      }
      const written = await deps.store.append([
        {
          ...newEnvelope(await deps.store.head(deps.device), now, deps),
          type: "event.voided",
          data: { event_id: mark, reason: "" },
        },
      ]);
      if (!written.ok) {
        throw new Error(`unmarkClientHeld: ${refusal(written.error)}`);
      }
      return true;
    });
    await refresh();
    if (voided) {
      deps.onUnmarked();
      await deps.onHeld();
    }
  }

  // The receipts of the payments picked from those still waiting are issued:
  // one record for them all. The pick reads the journal inside the queue, so
  // a payment marked meanwhile is not marked twice; none left, nothing written.
  async function markReceipts(
    pick: (pending: readonly PaymentId[]) => readonly PaymentId[],
  ): Promise<void> {
    await deps.writes(async () => {
      const { state, now } = await rowsNow();
      const [first, ...rest] = pick(pendingReceipts(state).map((p) => p.id));
      if (first === undefined) {
        return;
      }
      const envelope = newEnvelopes(await deps.store.head(deps.device), now, deps);
      const change = (id: PaymentId): PaymentChanged => ({
        ...envelope(),
        type: "payment.changed",
        data: { payment_id: id, receipt_status: "issued" },
      });
      const written = await deps.store.append([change(first), ...rest.map(change)]);
      if (!written.ok) {
        throw new Error(`markReceipts: ${refusal(written.error)}`);
      }
    });
    await refresh();
  }

  // «Чек есть» at a payment of the receipts line.
  async function markReceipt(ctx: ActionContext): Promise<void> {
    await markReceipts((pending) => pending.filter((id) => id === ctx.key));
  }

  // «Отметить все»: every payment of the line, the oldest first.
  async function markAllReceipts(): Promise<void> {
    await markReceipts((pending) => pending);
  }

  async function setFilter(ctx: ActionContext): Promise<void> {
    const next = parseFilter(ctx.args["filter"] ?? "");
    if (next === null) {
      throw new Error(`setFilter: unknown filter ${JSON.stringify(ctx.args["filter"])}`);
    }
    filter = next;
    // The choice is made: the menu closes.
    ctx.element.closest("details")?.removeAttribute("open");
    await refresh();
  }

  async function setQuery(ctx: ActionContext): Promise<void> {
    if (!(ctx.element instanceof HTMLInputElement)) {
      throw new Error("setQuery: used outside an <input>");
    }
    query = ctx.element.value;
    await refresh();
  }

  return {
    actions: {
      markClientHeld,
      unmarkClientHeld,
      markReceipt,
      markAllReceipts,
      setFilter,
      setQuery,
    },
    refresh,
  };
}
