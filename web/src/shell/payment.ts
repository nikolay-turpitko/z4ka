// The «Оплата» form: one form for the debt, a one-off lesson
// and a block. It opens with its client — from a panel row or from outside —
// and offers two parts, each with its tick: the debt of the client's blocks
// (the sum about and the lessons, both editable) and new lessons (1, 5, 10 or
// another number, the price, «оплатит позже»). With no debt there is one part
// and no tick; with neither part ticked «Сохранить» is off. It writes the new block and the
// one payment of both parts as one record, dated today, and goes back.
// Words come from the catalog in the markup; the view carries the client's
// name, field texts, flags and the total.
import type { Action, ActionContext, Fields, Submit } from "../bind/bind.ts";
import {
  debtMoney,
  owedLessons,
  unchargedLessons,
  unpaidLessons,
  unpaidMoney,
} from "../domain/debt.ts";
import { type ClientState, fifoBlocks } from "../domain/fold.ts";
import type { BlockId, ClientId, PaymentId } from "../domain/ids.brand.ts";
import type { JournalEvent, NonEmpty } from "../domain/journal.ts";
import { addMoney, type Money, ZERO_MONEY } from "../domain/money.brand.ts";
import { parseMoney } from "../domain/money_input.ts";
import { lessonPrice, lessonsOf, type PaymentDraft, paymentParts } from "../domain/payment.ts";
import type { Time } from "../domain/time.brand.ts";
import { type EnvelopeDeps, newEnvelopes } from "./envelope.ts";
import type { CatalogErrors, CatalogKey } from "./i18n.ts";
import { localDate } from "./local_time.ts";
import { CURRENCY, formatMoney, moneyField } from "./money.ts";
import type { Serial } from "./serial.ts";
import { type JournalStore, refusal } from "./store.ts";

// The number of new lessons the form starts with: the usual block, «пока так».
const COUNT = "5";

// hasDebt: the client's blocks have lessons not paid, the debt line is there;
// it offers the lessons taken and not paid or, with none, all the unpaid ones
// (a block sold to be paid later, paid before it is taken; «пока так»);
// isDebt, isFresh: the ticks the form opens with; isDebtOpen, isFreshOpen: the
// fields of a part are shown while it is ticked. uncharged: lessons taken
// past the blocks, which new lessons settle first.
export type PaymentView = {
  readonly alias: string;
  readonly hasDebt: boolean;
  readonly isDebt: boolean;
  readonly isFresh: boolean;
  readonly isDebtOpen: boolean;
  readonly isFreshOpen: boolean;
  // Neither part is ticked: nothing to save.
  readonly cannotSave: boolean;
  readonly debtAmount: string;
  readonly debtLessons: string;
  readonly hasUncharged: boolean;
  readonly uncharged: number;
  readonly count: string;
  readonly price: string;
  readonly hasPerLesson: boolean;
  readonly perLesson: string;
  readonly total: string;
};

export type PaymentDeps = EnvelopeDeps & {
  readonly store: JournalStore;
  // The page's one queue of writes (src/shell/serial.ts).
  readonly writes: Serial;
  // Puts the screen's forms back to their markup; the view fills them anew.
  readonly resetForms: () => void;
  readonly now: () => Time;
  readonly newBlockId: () => BlockId;
  readonly newPaymentId: () => PaymentId;
  readonly locale: string;
  // The device's zone when absent: the day of the purchase is taken there.
  readonly timeZone?: string;
  readonly openScreen: () => void;
  readonly onSaved: () => Promise<void>;
  readonly goBack: () => void;
  readonly show: (view: PaymentView) => void;
};

// How the form opens: "usual" — the debt ticked when there is one, else new
// lessons; "fresh" — new lessons ticked, the debt offered but not ticked
// («Новый блок» of the client card).
export type PaymentStart = "usual" | "fresh";

export type PaymentScreen = {
  // The view before any opening: no client.
  readonly initial: PaymentView;
  // openPayment: the client of the panel row (its key) or of data-arg-client.
  readonly actions: Readonly<Record<"openPayment" | "paymentTotal" | "setPaymentCount", Action>>;
  readonly submits: Readonly<Record<"savePayment", Submit>>;
  // A fresh form for the client on the journal as it is now, then the screen.
  open(client: ClientId, start?: PaymentStart): Promise<void>;
};

// What an opening knows.
type Form = { readonly client: ClientState; readonly view: PaymentView };

// The ticked parts as the form's fields say; new lessons alone have no tick.
type Ticks = { readonly isDebt: boolean; readonly isFresh: boolean; readonly isLater: boolean };

function ticksOf(fields: Fields, hasDebt: boolean): Ticks {
  return {
    isDebt: hasDebt && fields["debt"] !== undefined,
    isFresh: !hasDebt || fields["fresh"] !== undefined,
    isLater: fields["later"] !== undefined,
  };
}

function fieldsOf(form: HTMLFormElement): Fields {
  const fields: Record<string, string> = {};
  for (const [name, value] of new FormData(form)) {
    if (typeof value === "string") {
      fields[name] = value;
    }
  }
  return fields;
}

const EMPTY: PaymentView = {
  alias: "",
  hasDebt: false,
  isDebt: false,
  isFresh: true,
  isDebtOpen: false,
  isFreshOpen: true,
  cannotSave: false,
  debtAmount: "",
  debtLessons: "",
  hasUncharged: false,
  uncharged: 0,
  count: COUNT,
  price: "",
  hasPerLesson: false,
  perLesson: "",
  total: "",
};

export function paymentScreen(deps: PaymentDeps): PaymentScreen {
  const initial: PaymentView = { ...EMPTY, total: formatMoney(ZERO_MONEY, CURRENCY, deps.locale) };
  let form: Form | undefined;

  function opened(): Form {
    if (form === undefined) {
      throw new Error("payment: the form is not open");
    }
    return form;
  }

  function update(next: Form): void {
    form = next;
    deps.show(next.view);
  }

  // What the ticked parts bring now; a sum the form cannot read counts as none.
  function totalOf(fields: Fields, ticks: Ticks): string {
    const read = (name: string): Money => {
      const sum = parseMoney(fields[name] ?? "");
      return sum.ok ? sum.value : ZERO_MONEY;
    };
    const debt = ticks.isDebt ? read("debtAmount") : ZERO_MONEY;
    const fresh = ticks.isFresh && !ticks.isLater ? read("price") : ZERO_MONEY;
    const total = addMoney(debt, fresh);
    // Two sums the input took add up to a safe integer.
    return total.ok ? formatMoney(total.value, CURRENCY, deps.locale) : "";
  }

  // The price of one lesson of the new block, or null when the line is not
  // there: new lessons unticked, no whole number of them, no price or zero.
  function perLessonOf(fields: Fields, ticks: Ticks): string | null {
    if (!ticks.isFresh) {
      return null;
    }
    const lessons = lessonsOf(fields["count"] ?? "", 1);
    const price = parseMoney(fields["price"] ?? "");
    if (lessons === null || !price.ok || !(price.value > ZERO_MONEY)) {
      return null;
    }
    return formatMoney(lessonPrice(price.value, lessons), CURRENCY, deps.locale);
  }

  // The view of the fields as they are now: the open parts, the total and the
  // price of one lesson.
  function fieldsView(f: Form, fields: Fields, ticks: Ticks): PaymentView {
    const perLesson = perLessonOf(fields, ticks);
    return {
      ...f.view,
      isDebtOpen: ticks.isDebt,
      isFreshOpen: ticks.isFresh,
      cannotSave: !ticks.isDebt && !ticks.isFresh,
      total: totalOf(fields, ticks),
      hasPerLesson: perLesson !== null,
      perLesson: perLesson ?? "",
    };
  }

  async function open(client: ClientId, start: PaymentStart = "usual"): Promise<void> {
    const state = await deps.store.state();
    const c = state.clients.get(client);
    if (c === undefined) {
      throw new Error(`payment: no client ${client}`);
    }
    const blocks = fifoBlocks(state.blocks, client);
    const owed = blocks.reduce((n, b) => n + owedLessons(b), 0);
    const unpaid = blocks.reduce((n, b) => n + unpaidLessons(b), 0);
    const inMoney = owed > 0 ? debtMoney(blocks) : unpaidMoney(blocks);
    if (!inMoney.ok) {
      throw new Error(`payment: the debt of client ${client} is out of range`);
    }
    const hasDebt = unpaid > 0;
    const debt = inMoney.value ?? ZERO_MONEY;
    const uncharged = unchargedLessons(state, client);
    // A debtor pays the debt first, unless new lessons are asked for.
    const isDebt = hasDebt && start === "usual";
    deps.resetForms();
    update({
      client: c,
      view: {
        alias: c.alias,
        hasDebt,
        isDebt,
        isFresh: !isDebt,
        isDebtOpen: isDebt,
        isFreshOpen: !isDebt,
        cannotSave: false,
        debtAmount: hasDebt ? moneyField(debt) : "",
        debtLessons: hasDebt ? String(owed > 0 ? owed : unpaid) : "",
        hasUncharged: uncharged > 0,
        uncharged,
        count: COUNT,
        price: "",
        hasPerLesson: false,
        perLesson: "",
        total: formatMoney(isDebt ? debt : ZERO_MONEY, CURRENCY, deps.locale),
      },
    });
    deps.openScreen();
  }

  async function openPayment(ctx: ActionContext): Promise<void> {
    const raw = ctx.key ?? ctx.args["client"];
    const state = await deps.store.state();
    const client = [...state.clients.keys()].find((id) => id === raw);
    if (client === undefined) {
      throw new Error(`openPayment: no client ${JSON.stringify(raw)}`);
    }
    await open(client);
  }

  // Any field of the form changed: the parts shown and the total follow.
  function paymentTotal(ctx: ActionContext): void {
    if (!(ctx.element instanceof HTMLFormElement)) {
      throw new Error("paymentTotal: used outside a <form>");
    }
    const f = opened();
    const fields = fieldsOf(ctx.element);
    const ticks = ticksOf(fields, f.view.hasDebt);
    update({ ...f, view: fieldsView(f, fields, ticks) });
  }

  // 1, 5 or 10: the number goes into the count field, as if typed.
  function setPaymentCount(ctx: ActionContext): void {
    const formElement = ctx.element.closest("form");
    const count = formElement?.elements.namedItem("count");
    if (!(count instanceof HTMLInputElement) || !(formElement instanceof HTMLFormElement)) {
      throw new Error("setPaymentCount: no count field in the form");
    }
    count.value = ctx.args["count"] ?? "";
    // The field is written directly, so no input event comes: the total and
    // the price of one lesson are recounted here.
    const f = opened();
    const fields = fieldsOf(formElement);
    update({ ...f, view: fieldsView(f, fields, ticksOf(fields, f.view.hasDebt)) });
  }

  async function savePayment(fields: Fields): Promise<CatalogErrors | undefined> {
    const f = opened();
    const ticks = ticksOf(fields, f.view.hasDebt);
    const errors: Record<string, CatalogKey> = {};
    if (!ticks.isDebt && !ticks.isFresh) {
      throw new Error("savePayment: nothing ticked, the button is off then");
    }
    let debt: PaymentDraft["debt"] = null;
    if (ticks.isDebt) {
      const amount = parseMoney(fields["debtAmount"] ?? "");
      const lessons = lessonsOf(fields["debtLessons"] ?? "", 0);
      if (!amount.ok) {
        errors["debtAmount"] = `payment.error.money.${amount.error.kind}`;
      }
      if (lessons === null) {
        errors["debtLessons"] = "payment.error.lessons";
      }
      if (amount.ok && lessons !== null) {
        debt = { amount: amount.value, lessons };
      }
    }
    let fresh: { readonly purchased: number; readonly price: Money } | null = null;
    if (ticks.isFresh) {
      const purchased = lessonsOf(fields["count"] ?? "", 1);
      const price = parseMoney(fields["price"] ?? "");
      if (purchased === null) {
        errors["count"] = "payment.error.count";
      }
      if (!price.ok) {
        errors["price"] = `payment.error.money.${price.error.kind}`;
      }
      if (purchased !== null && price.ok) {
        fresh = { purchased, price: price.value };
      }
    }
    if (Object.keys(errors).length > 0) {
      return errors;
    }
    // The split reads the journal inside the queue: the blocks it pays are
    // the ones written before it.
    const refused = await deps.writes(async (): Promise<CatalogErrors | undefined> => {
      const state = await deps.store.state();
      const block = fresh === null ? null : deps.newBlockId();
      const parts = paymentParts(fifoBlocks(state.blocks, f.client.id), {
        debt,
        fresh:
          fresh === null || block === null
            ? null
            : { block, purchased: fresh.purchased, price: fresh.price, isLater: ticks.isLater },
      });
      if (!parts.ok) {
        switch (parts.error.kind) {
          case "total":
            return { price: "payment.error.total" };
          case "no_block":
            return { debtAmount: "payment.error.noDebt" };
          default:
            // The fields were read within the limits the split takes.
            throw new Error(`savePayment: ${JSON.stringify(parts.error)}`);
        }
      }
      const now = deps.now();
      const envelope = newEnvelopes(await deps.store.head(deps.device), now, deps);
      const record: JournalEvent[] = [];
      if (fresh !== null && block !== null) {
        record.push({
          ...envelope(),
          type: "block.created",
          data: {
            id: block,
            client_id: f.client.id,
            purchased: fresh.purchased,
            price: fresh.price,
            purchased_on: localDate(now, deps.timeZone),
            expires_on: null,
          },
        });
      }
      const [first, ...rest] = parts.value;
      if (first !== undefined) {
        // Nothing received waits for no receipt («пока так»).
        const isNothing = parts.value.every((p) => p.amount === ZERO_MONEY);
        record.push({
          ...envelope(),
          type: "payment.recorded",
          data: {
            id: deps.newPaymentId(),
            client_id: f.client.id,
            parts: [first, ...rest],
            paid_at: now,
            receipt_status: isNothing
              ? "none"
              : fields["receipt"] === undefined
                ? "pending"
                : "issued",
            note: "",
          },
        });
      }
      const [head, ...tail] = record;
      if (head === undefined) {
        throw new Error("savePayment: a ticked part wrote nothing");
      }
      const batch: NonEmpty<JournalEvent> = [head, ...tail];
      const written = await deps.store.append(batch);
      if (!written.ok) {
        throw new Error(`savePayment: ${refusal(written.error)}`);
      }
      return undefined;
    });
    if (refused !== undefined) {
      return refused;
    }
    await deps.onSaved();
    deps.goBack();
    return undefined;
  }

  return {
    initial,
    actions: { openPayment, paymentTotal, setPaymentCount },
    submits: { savePayment },
    open,
  };
}
