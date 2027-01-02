// The client card on the journal: a panel row opens
// it with its client; it shows the client's summary, blocks, lessons to come,
// notes and history, and handles the card's actions: «Состоялось», the
// undo of a mark, of a payment and of a block sold by mistake (event.voided),
// the archive (client.changed),
// and the ways into the payment form and the new lesson form with this client. Words come from the catalog in the
// markup; the view carries only names, numbers, formatted moments and flags.
import type { Action, ActionContext } from "../bind/bind.ts";
import {
  type CardLesson,
  type CardPayment,
  type ClientCard,
  canRemove,
  clientCard,
} from "../domain/card.ts";
import { unpaidMoney } from "../domain/debt.ts";
import type { BlockState } from "../domain/fold.ts";
import type { ClientId, EventId, PaymentId } from "../domain/ids.brand.ts";
import type { ClientStatus, JournalEvent } from "../domain/journal.ts";
import { PANEL_DEFAULTS, type PanelOptions } from "../domain/panel.ts";
import type { Time } from "../domain/time.brand.ts";
import { type EnvelopeDeps, newEnvelope } from "./envelope.ts";
import { CURRENCY, formatMoney } from "./money.ts";
import type { PaymentStart } from "./payment.ts";
import type { Serial } from "./serial.ts";
import { type Head, type JournalStore, refusal } from "./store.ts";
import { formatDay, formatNext, formatPast } from "./when.ts";

// One row of data-list="client.blocks" and "client.pastBlocks"; `key` is the
// block id. paid: lessons paid; received: the money for the block; unpaid:
// the money for its lessons not paid yet, taken or not, when above zero.
export type CardBlockView = {
  readonly key: string;
  readonly purchased: number;
  readonly purchasedOn: string;
  readonly attended: number;
  readonly left: number;
  readonly paid: number;
  readonly received: string;
  readonly isUnpaid: boolean;
  readonly unpaid: string;
  readonly price: string;
  // «Убрать блок» is there: nothing but the sale itself (canRemove).
  readonly canRemove: boolean;
};

// One row of data-list="client.payments"; `key` is the payment id. The receipt
// is one of three: issued, awaited, or not needed (neither flag).
export type CardPaymentView = {
  readonly key: string;
  readonly at: string;
  readonly total: string;
  readonly lessons: number;
  readonly hasReceipt: boolean;
  readonly isReceiptPending: boolean;
};

// The payment «Отменить оплату» asks about.
export type CardAskedView = {
  readonly at: string;
  readonly total: string;
  readonly hasReceipt: boolean;
};

// One row of data-list="client.lessons" and "client.history"; `key` is the
// lesson id. canSwitch: the lesson has its «Состоялось» switch — it may be
// marked now or is held; a started one always has.
export type CardLessonView = {
  readonly key: string;
  readonly at: string;
  readonly canSwitch: boolean;
  readonly isHeld: boolean;
};

// The badge flags and numbers are those of the panel row; hasDebtMoney: the
// debt has a sum above zero to show (a block at no price owes none). isOffer: the blocks end or run low, time to offer a
// new one. notesOpen, pastOpen and the history's share: what the screen lets the master
// unfold here, not a fact of the journal.
export type ClientCardView = {
  readonly alias: string;
  readonly isDebt: boolean;
  readonly isOverdue: boolean;
  readonly isUncharged: boolean;
  readonly isEnded: boolean;
  readonly isLow: boolean;
  readonly isOk: boolean;
  readonly hasDebt: boolean;
  readonly debt: number;
  readonly hasDebtMoney: boolean;
  readonly debtMoney: string;
  readonly remaining: number;
  readonly purchased: number;
  // Lessons taken in the blocks that still have lessons left.
  readonly attended: number;
  // Lessons not paid yet, none of them owed, and their money.
  readonly isAwaiting: boolean;
  readonly awaiting: string;
  // Neither a debt nor lessons not paid yet.
  readonly isSettled: boolean;
  readonly isArchived: boolean;
  // Lessons paid ahead, and all the lessons to come: what «В архив» warns of,
  // with the debt.
  readonly hasPrepaid: boolean;
  readonly prepaid: number;
  readonly hasPlanned: boolean;
  readonly planned: number;
  readonly hasNext: boolean;
  readonly next: string;
  readonly isOffer: boolean;
  readonly hasBlocks: boolean;
  readonly blocks: readonly CardBlockView[];
  readonly hasPastBlocks: boolean;
  readonly pastBlocks: readonly CardBlockView[];
  readonly hasLessons: boolean;
  readonly lessons: readonly CardLessonView[];
  readonly hasNotes: boolean;
  readonly notes: string;
  readonly notesOpen: boolean;
  readonly pastOpen: boolean;
  readonly hasHistory: boolean;
  readonly history: readonly CardLessonView[];
  readonly hasMoreHistory: boolean;
  readonly historyTotal: number;
  readonly pastCount: number;
  readonly hasPayments: boolean;
  readonly payments: readonly CardPaymentView[];
  readonly hasMorePayments: boolean;
  readonly paymentsTotal: number;
  readonly asked: CardAskedView;
};

export type ClientCardDeps = EnvelopeDeps & {
  readonly store: JournalStore;
  // The page's one queue of writes (src/shell/serial.ts).
  readonly writes: Serial;
  readonly now: () => Time;
  readonly locale: string;
  // The device's zone when absent.
  readonly timeZone?: string;
  readonly options?: PanelOptions;
  // Shows the card's screen, as a link to it does.
  readonly openScreen: () => void;
  // The payment form with the client: «Оплата» as the panel's, «Новый блок»
  // on new lessons.
  readonly openPayment: (client: ClientId, start: PaymentStart) => Promise<void>;
  // The new lesson form with the client picked.
  readonly newLesson: (client: ClientId) => Promise<void>;
  // A mark was taken off here: the master is told what that means.
  readonly onUnmarked: () => void;
  // Opens the question of «Отменить оплату», filled with the payment.
  readonly askVoidPayment: () => void;
  // A payment or a block was voided here: the master is told what is owed now.
  readonly onVoided: (what: "payment" | "block") => void;
  // Opens the question of «В архив»: the card's view has what it warns of.
  readonly askArchive: () => void;
  // The client went to the archive (true) or came back.
  readonly onArchived: (isArchived: boolean) => void;
  // A lesson was marked held or unmarked here, a payment or a block voided, the
  // client archived or taken back: the
  // other screens draw themselves again.
  readonly onChanged: () => Promise<void>;
  readonly show: (view: ClientCardView) => void;
};

export type ClientCardScreen = {
  // The view before any opening: no client.
  readonly initial: ClientCardView;
  // openClient: the client of the panel row (its key).
  readonly actions: Readonly<
    Record<
      | "openClient"
      | "setCardLessonHeld"
      | "showAllHistory"
      | "showAllPayments"
      | "askVoidPayment"
      | "voidPayment"
      | "removeBlock"
      | "archiveClient"
      | "confirmArchive"
      | "restoreClient"
      | "toggleNotes"
      | "togglePast"
      | "cardPayment"
      | "cardNewLesson",
      Action
    >
  >;
  // Draws the open card again from the journal; nothing while none is open.
  refresh(): Promise<ClientCardView | undefined>;
};

// The latest lessons of the history, and payments, on the card before «Показать
// все».
const HISTORY_SHOWN = 5;

const NOT_ASKED: CardAskedView = { at: "", total: "", hasReceipt: false };

const EMPTY: ClientCardView = {
  alias: "",
  isDebt: false,
  isOverdue: false,
  isUncharged: false,
  isEnded: false,
  isLow: false,
  isOk: false,
  hasDebt: false,
  debt: 0,
  hasDebtMoney: false,
  debtMoney: "",
  remaining: 0,
  purchased: 0,
  attended: 0,
  isAwaiting: false,
  awaiting: "",
  isSettled: true,
  isArchived: false,
  hasPrepaid: false,
  prepaid: 0,
  hasPlanned: false,
  planned: 0,
  hasNext: false,
  next: "",
  isOffer: false,
  hasBlocks: false,
  blocks: [],
  hasPastBlocks: false,
  pastBlocks: [],
  hasLessons: false,
  lessons: [],
  hasNotes: false,
  notes: "",
  notesOpen: false,
  pastOpen: false,
  hasHistory: false,
  history: [],
  hasMoreHistory: false,
  historyTotal: 0,
  pastCount: 0,
  hasPayments: false,
  payments: [],
  hasMorePayments: false,
  paymentsTotal: 0,
  asked: NOT_ASKED,
};

export function clientCardScreen(deps: ClientCardDeps): ClientCardScreen {
  const options = deps.options ?? PANEL_DEFAULTS;
  // The client of the card open now.
  let client: ClientId | undefined;
  // What the master unfolded on the screen: a new client starts folded.
  let notesOpen = false;
  let historyOpen = false;
  let pastOpen = false;
  let paymentsOpen = false;
  // The payment in the question of «Отменить оплату», as it was shown.
  let asked: { readonly id: PaymentId; readonly view: CardAskedView } | undefined;

  function blockView(b: BlockState): CardBlockView {
    const unpaid = unpaidMoney([b]);
    if (!unpaid.ok) {
      throw new Error(`clientCard: the unpaid sum of block ${b.id} is out of range`);
    }
    return {
      key: b.id,
      purchased: b.purchased,
      purchasedOn: formatDay(b.purchasedOn, deps.locale, false),
      attended: b.attended,
      left: Math.max(0, b.purchased - b.attended),
      paid: b.paid,
      received: formatMoney(b.paidAmount, CURRENCY, deps.locale),
      isUnpaid: unpaid.value !== null && unpaid.value > 0,
      unpaid: unpaid.value === null ? "" : formatMoney(unpaid.value, CURRENCY, deps.locale),
      price: formatMoney(b.price, CURRENCY, deps.locale),
      canRemove: canRemove(b),
    };
  }

  function paymentView(p: CardPayment): CardPaymentView {
    return {
      key: p.id,
      at: formatPast(p.paidAt, deps.locale, deps.timeZone),
      total: formatMoney(p.total, CURRENCY, deps.locale),
      lessons: p.lessons,
      hasReceipt: p.receiptStatus === "issued",
      isReceiptPending: p.receiptStatus === "pending",
    };
  }

  function lessonView(l: CardLesson, at: string): CardLessonView {
    const isHeld = l.completion !== null;
    return { key: l.id, at, canSwitch: l.canHold || isHeld, isHeld };
  }

  function viewOf(card: ClientCard, now: Time): ClientCardView {
    const r = card.row;
    const history = card.history.map((l) =>
      lessonView(l, formatPast(l.startsAt, deps.locale, deps.timeZone)),
    );
    return {
      alias: r.alias,
      isDebt: r.status === "debt",
      isOverdue: r.status === "overdue",
      isUncharged: r.status === "uncharged",
      isEnded: r.status === "ended",
      isLow: r.status === "low",
      isOk: r.status === "ok",
      hasDebt: r.debt > 0,
      debt: r.debt,
      hasDebtMoney: r.debtMoney !== null && r.debtMoney > 0,
      debtMoney: r.debtMoney === null ? "" : formatMoney(r.debtMoney, CURRENCY, deps.locale),
      remaining: r.remaining,
      purchased: r.purchased,
      attended: r.purchased - r.remaining,
      isAwaiting: r.awaiting !== null,
      awaiting: r.awaiting === null ? "" : formatMoney(r.awaiting, CURRENCY, deps.locale),
      isSettled: r.debt === 0 && r.awaiting === null,
      isArchived: card.isArchived,
      hasPrepaid: card.prepaid > 0,
      prepaid: card.prepaid,
      hasPlanned: card.planned > 0,
      planned: card.planned,
      hasNext: r.next !== null,
      next: r.next === null ? "" : formatNext(r.next, now, deps.locale, deps.timeZone),
      isOffer: !card.isArchived && (r.status === "ended" || r.status === "low"),
      hasBlocks: card.blocks.length > 0,
      blocks: card.blocks.map(blockView),
      hasPastBlocks: card.pastBlocks.length > 0,
      pastBlocks: card.pastBlocks.map(blockView),
      pastCount: card.pastBlocks.length,
      hasLessons: card.upcoming.length > 0,
      lessons: card.upcoming.map((l) =>
        lessonView(l, formatNext(l.startsAt, now, deps.locale, deps.timeZone)),
      ),
      hasNotes: card.notes !== "",
      notes: card.notes,
      notesOpen,
      pastOpen,
      hasHistory: history.length > 0,
      history: historyOpen ? history : history.slice(0, HISTORY_SHOWN),
      hasMoreHistory: !historyOpen && history.length > HISTORY_SHOWN,
      historyTotal: history.length,
      hasPayments: card.payments.length > 0,
      payments: (paymentsOpen ? card.payments : card.payments.slice(0, HISTORY_SHOWN)).map(
        paymentView,
      ),
      hasMorePayments: !paymentsOpen && card.payments.length > HISTORY_SHOWN,
      paymentsTotal: card.payments.length,
      asked: asked?.view ?? NOT_ASKED,
    };
  }

  async function cardNow(of: ClientId): Promise<{
    readonly card: ClientCard;
    readonly now: Time;
  }> {
    const state = await deps.store.state();
    const now = deps.now();
    const card = clientCard(state, of, now, options);
    if (card === null) {
      throw new Error(`clientCard: no client ${of}`);
    }
    return { card, now };
  }

  async function draw(of: ClientId): Promise<ClientCardView> {
    const { card, now } = await cardNow(of);
    client = of;
    const view = viewOf(card, now);
    deps.show(view);
    return view;
  }

  function opened(): ClientId {
    if (client === undefined) {
      throw new Error("clientCard: no card is open");
    }
    return client;
  }

  // A panel row: the card of its client, filled before the screen shows.
  async function openClient(ctx: ActionContext): Promise<void> {
    ctx.event.preventDefault();
    const raw = ctx.key;
    const state = await deps.store.state();
    const found = [...state.clients.keys()].find((id) => id === raw);
    if (found === undefined) {
      throw new Error(`openClient: no client ${JSON.stringify(raw)}`);
    }
    if (found !== client) {
      notesOpen = false;
      historyOpen = false;
      pastOpen = false;
      paymentsOpen = false;
      asked = undefined;
    }
    await draw(found);
    deps.openScreen();
  }

  async function refresh(): Promise<ClientCardView | undefined> {
    if (client !== undefined) {
      return await draw(client);
    }
    return undefined;
  }

  // Writes one event the card's current state picks, if it still picks one;
  // then the card and the other screens draw again.
  async function write(
    pick: (card: ClientCard, head: Head, now: Time) => JournalEvent | null,
    what: string,
  ): Promise<{ readonly view: ClientCardView | undefined; readonly done: boolean }> {
    const of = opened();
    const done = await deps.writes(async () => {
      const { card, now } = await cardNow(of);
      const event = pick(card, await deps.store.head(deps.device), now);
      if (event === null) {
        // The card changed since it was drawn: nothing to write any more.
        return false;
      }
      const written = await deps.store.append([event]);
      if (!written.ok) {
        throw new Error(`${what}: ${refusal(written.error)}`);
      }
      return true;
    });
    const view = await refresh();
    if (done) {
      await deps.onChanged();
    }
    return { view, done };
  }

  // The «Состоялось» switch of a row: on writes lesson.completed, off voids
  // the mark itself (event.voided, its completion as data.event_id), no
  // question asked.
  async function setCardLessonHeld(ctx: ActionContext): Promise<void> {
    const key = ctx.key;
    if (key === undefined) {
      throw new Error("setCardLessonHeld: used outside a lesson row");
    }
    if (!(ctx.element instanceof HTMLInputElement)) {
      throw new Error("setCardLessonHeld: not a switch");
    }
    const el = ctx.element;
    const want = el.checked;
    const { view, done } = await write((card, head, now) => {
      const lesson = [...card.upcoming, ...card.history].find((l) => l.id === key);
      if (want) {
        return lesson === undefined || !lesson.canHold
          ? null
          : {
              ...newEnvelope(head, now, deps),
              type: "lesson.completed",
              data: { lesson_id: lesson.id, occurred_at: now },
            };
      }
      return lesson === undefined || lesson.completion === null
        ? null
        : {
            ...newEnvelope(head, now, deps),
            type: "event.voided",
            data: { event_id: lesson.completion, reason: "" },
          };
    }, "setCardLessonHeld");
    // The switch stands as the fresh view says, not as the touch left it.
    const rows = view === undefined ? [] : [...view.lessons, ...view.history];
    el.checked = rows.some((l) => l.key === key && l.isHeld);
    if (done && !want) {
      deps.onUnmarked();
    }
  }

  // «Показать все (N)» under the history: the rest of the started lessons.
  async function showAllHistory(): Promise<void> {
    historyOpen = true;
    await draw(opened());
  }

  async function showAllPayments(): Promise<void> {
    paymentsOpen = true;
    await draw(opened());
  }

  // «Отменить оплату» asks first: it is about money.
  // The question names the client, the sum and the moment of this payment.
  async function askVoidPayment(ctx: ActionContext): Promise<void> {
    const of = opened();
    const { card } = await cardNow(of);
    const found = card.payments.find((p) => p.id === ctx.key);
    if (found === undefined) {
      // Gone since the card was drawn: nothing to ask about.
      await refresh();
      return;
    }
    const { at, total, hasReceipt } = paymentView(found);
    asked = { id: found.id, view: { at, total, hasReceipt } };
    await draw(of);
    deps.askVoidPayment();
  }

  // Voids the event `target` finds in the fresh card, then tells the master.
  async function voidEvent(
    target: (card: ClientCard) => EventId | undefined,
    what: "payment" | "block",
  ): Promise<void> {
    const { done } = await write((card, head, now) => {
      const event = target(card);
      return event === undefined
        ? null
        : {
            ...newEnvelope(head, now, deps),
            type: "event.voided",
            data: { event_id: event, reason: "" },
          };
    }, `void ${what}`);
    if (done) {
      deps.onVoided(what);
    }
  }

  // «Да» of the question. The blocks stay, sold with this payment or not: they
  // are unpaid again.
  async function voidPayment(): Promise<void> {
    const id = asked?.id;
    if (id === undefined) {
      throw new Error("voidPayment: no payment was asked about");
    }
    await voidEvent((card) => card.payments.find((p) => p.id === id)?.event, "payment");
  }

  // «Убрать блок» of a row, after its question: the sale is voided, if the
  // block is still nothing but a sale.
  async function removeBlock(ctx: ActionContext): Promise<void> {
    await voidEvent(
      (card) => card.blocks.find((b) => b.id === ctx.key && canRemove(b))?.event,
      "block",
    );
  }

  async function setStatus(status: ClientStatus): Promise<void> {
    const of = opened();
    const isArchived = status === "archived";
    const { done } = await write(
      (card, head, now) =>
        card.isArchived === isArchived
          ? null
          : {
              ...newEnvelope(head, now, deps),
              type: "client.changed",
              data: { client_id: of, status },
            },
      `client ${status}`,
    );
    if (done) {
      deps.onArchived(isArchived);
    }
  }

  // «В архив» asks only when there is something to warn of: it is undone by
  // one touch, and nothing is lost by it.
  async function archiveClient(): Promise<void> {
    const view = await draw(opened());
    if (view.hasDebt || view.hasPrepaid || view.hasPlanned) {
      deps.askArchive();
      return;
    }
    await setStatus("archived");
  }

  // A touch on the notes: the two folded lines open whole, another touch
  // folds them. A text that fits two lines looks the same either way.
  async function toggleNotes(): Promise<void> {
    notesOpen = !notesOpen;
    await draw(opened());
  }

  // «Прошлые блоки (N)» opened or folded by a touch: the screen keeps it for
  // this client, the next one starts folded.
  async function togglePast(ctx: ActionContext): Promise<void> {
    pastOpen = ctx.element instanceof HTMLDetailsElement && ctx.element.open;
    await draw(opened());
  }

  return {
    initial: EMPTY,
    actions: {
      openClient,
      setCardLessonHeld,
      showAllHistory,
      showAllPayments,
      askVoidPayment,
      voidPayment,
      removeBlock,
      archiveClient,
      confirmArchive: () => setStatus("archived"),
      restoreClient: () => setStatus("active"),
      toggleNotes,
      togglePast,
      cardPayment: () => deps.openPayment(opened(), "usual"),
      cardNewLesson: () => deps.newLesson(opened()),
    },
    refresh,
  };
}
