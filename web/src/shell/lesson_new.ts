// The «Новое занятие» screen («Новое занятие» of the bottom bar): the client
// from a list, the date, the time and the duration; writes lesson.created to
// the journal and goes back.
// Every opening starts afresh: the next free half hour, 60 minutes, nobody
// picked, or the client of the card it was opened from. Words come from the
// catalog in the markup; the view carries names, field texts and flags.
import type { Action, ActionContext, Fields, Submit } from "../bind/bind.ts";
import {
  type Busy,
  busyLessons,
  clientsByRecency,
  MAX_DURATION,
  nextFreeSlot,
  overlaps,
} from "../domain/booking.ts";
import type { ClientState } from "../domain/fold.ts";
import type { ClientId, LessonId } from "../domain/ids.brand.ts";
import type { JournalEvent, NonEmpty } from "../domain/journal.ts";
import { PANEL_DEFAULTS } from "../domain/panel.ts";
import type { Time } from "../domain/time.brand.ts";
import { type EnvelopeDeps, newEnvelopes } from "./envelope.ts";
import type { CatalogErrors, CatalogKey } from "./i18n.ts";
import { localParts, momentsOf } from "./local_time.ts";
import type { Serial } from "./serial.ts";
import { type JournalStore, refusal } from "./store.ts";

const DURATION = 60;
const RECENT = 5;

// One row of a client list; `key` is the client id.
// isPicked: the option the form opens with (its `selected` attribute; the
// master's own choice stays the field's).
export type LessonClientView = {
  readonly key: string;
  readonly alias: string;
  readonly isPicked: boolean;
};

// isWithoutClients: there are none at all. Which client is picked is the
// field's own state, as in any other field.
// isClash: a lesson already takes this time. canHold: the start is near
// enough to mark the lesson held at once;
// cannotHold: the switch is off for it, the form says why below.
export type LessonNewView = {
  readonly recentClients: readonly LessonClientView[];
  readonly restClients: readonly LessonClientView[];
  readonly hasRecent: boolean;
  readonly hasRest: boolean;
  readonly isWithoutClients: boolean;
  readonly isClash: boolean;
  readonly canHold: boolean;
  readonly cannotHold: boolean;
  readonly date: string;
  readonly time: string;
  readonly duration: string;
};

export type LessonNewDeps = EnvelopeDeps & {
  readonly store: JournalStore;
  // The page's one queue of writes (src/shell/serial.ts).
  readonly writes: Serial;
  // Puts the screen's forms back to their markup; the view fills them anew.
  readonly resetForms: () => void;
  readonly now: () => Time;
  readonly newLessonId: () => LessonId;
  // Orders the clients by the alphabet.
  readonly locale: string;
  // The device's zone when absent.
  readonly timeZone?: string;
  // The screen is shown: a second tap of «Новое занятие» keeps what was typed.
  readonly isOpen: () => boolean;
  // The schedule's FAB: the screen over the schedule, as a link opens it.
  readonly openScreen: () => void;
  // From a client card: the screen over the card, the client chosen.
  readonly openAbove: () => void;
  readonly onSaved: () => Promise<void>;
  readonly goBack: () => void;
  readonly show: (view: LessonNewView) => void;
};

export type LessonNewScreen = {
  readonly actions: Readonly<Record<"newLesson" | "checkLessonTime", Action>>;
  readonly submits: Readonly<Record<"saveLesson", Submit>>;
  // A fresh form on the journal as it is now. Called before the first render
  // too: the screen may be the first one shown (its address, a reload).
  prepare(): Promise<void>;
  // A fresh form with the client picked, then the screen (a client card).
  openFor(client: ClientId): Promise<void>;
};

// What an opening takes from the journal, and the warning since.
type Form = {
  // In the order of the list.
  readonly clients: readonly ClientState[];
  readonly busy: readonly Busy[];
  readonly start: Time;
  readonly isClash: boolean;
  readonly canHold: boolean;
  readonly picked: ClientId | null;
};

// The minutes of the duration field, or null: digits only, edges trimmed, a
// whole number above zero, a day at most.
function minutesOf(text: string): number | null {
  const trimmed = text.trim();
  if (!/^[0-9]+$/.test(trimmed)) {
    return null;
  }
  const n = Number(trimmed);
  return n > 0 && n <= MAX_DURATION ? n : null;
}

export function lessonNewScreen(deps: LessonNewDeps): LessonNewScreen {
  const alphabet = new Intl.Collator(deps.locale);
  let form: Form | undefined;

  function opened(): Form {
    if (form === undefined) {
      throw new Error("lessonNew: used before prepare()");
    }
    return form;
  }

  // The moment the fields name. In an hour the clocks repeat it is the earlier
  // one, unless the form itself offered the later.
  function startOf(fields: Fields, offered: Time): Time | null {
    const found = momentsOf(
      { date: fields["date"] ?? "", time: fields["time"] ?? "" },
      deps.timeZone,
    );
    return found.includes(offered) ? offered : (found[0] ?? null);
  }

  // The recent clients first: one of them is the likely choice; then the
  // rest, where the master looks by name.
  function inListOrder(byRecency: readonly ClientState[]): readonly ClientState[] {
    const rest = byRecency.slice(RECENT).sort((a, b) => alphabet.compare(a.alias, b.alias));
    return [...byRecency.slice(0, RECENT), ...rest];
  }

  function viewOf(f: Form): LessonNewView {
    const recent = f.clients.slice(0, RECENT);
    const rest = f.clients.slice(RECENT);
    return {
      recentClients: recent.map((c) => ({
        key: c.id,
        alias: c.alias,
        isPicked: c.id === f.picked,
      })),
      restClients: rest.map((c) => ({ key: c.id, alias: c.alias, isPicked: c.id === f.picked })),
      hasRecent: recent.length > 0,
      hasRest: rest.length > 0,
      isWithoutClients: f.clients.length === 0,
      isClash: f.isClash,
      canHold: f.canHold,
      cannotHold: !f.canHold,
      ...localParts(f.start, deps.timeZone),
      duration: String(DURATION),
    };
  }

  function update(next: Form): void {
    form = next;
    deps.show(viewOf(next));
  }

  async function prepare(picked: ClientId | null = null): Promise<void> {
    const state = await deps.store.state();
    const busy = busyLessons(state, deps.now());
    const start = nextFreeSlot(busy, deps.now(), DURATION);
    if (!start.ok) {
      throw new Error(`lessonNew: no free time: ${start.error.kind}`);
    }
    deps.resetForms();
    update({
      clients: inListOrder(clientsByRecency(state)),
      busy,
      start: start.value,
      isClash: false,
      canHold: start.value <= deps.now() + PANEL_DEFAULTS.holdAhead,
      picked,
    });
  }

  async function newLesson(): Promise<void> {
    if (deps.isOpen()) {
      return;
    }
    await prepare();
    deps.openScreen();
  }

  // The warning at the time fields; it does not stop the save.
  function checkLessonTime(ctx: ActionContext): void {
    if (!(ctx.element instanceof HTMLInputElement) || ctx.element.form === null) {
      throw new Error("checkLessonTime: used outside a form field");
    }
    const f = opened();
    const data = new FormData(ctx.element.form);
    const text = (name: string): string => String(data.get(name) ?? "");
    const start = startOf({ date: text("date"), time: text("time") }, f.start);
    const duration = minutesOf(text("duration"));
    update({
      ...f,
      isClash: start !== null && duration !== null && overlaps(f.busy, start, duration),
      canHold: start !== null && start <= deps.now() + PANEL_DEFAULTS.holdAhead,
    });
  }

  async function saveLesson(fields: Fields): Promise<CatalogErrors | undefined> {
    const f = opened();
    const client = f.clients.find((c) => c.id === fields["client"]);
    const start = startOf(fields, f.start);
    const duration = minutesOf(fields["duration"] ?? "");
    const errors: Record<string, CatalogKey> = {};
    if (client === undefined) {
      errors["client"] = "lessonNew.error.client";
    }
    if (fields["date"] === "") {
      errors["date"] = "lessonNew.error.date";
    } else if (fields["time"] === "") {
      errors["time"] = "lessonNew.error.time";
    } else if (start === null) {
      errors["time"] = "lessonNew.error.skipped";
    }
    if (duration === null) {
      errors["duration"] = "lessonNew.error.duration";
    }
    if (client === undefined || start === null || duration === null) {
      return errors;
    }
    await deps.writes(async () => {
      const head = await deps.store.head(deps.device);
      // The clock may have moved while the form was open: the mark is written
      // only if the start is still within the half hour.
      const now = deps.now();
      const id = deps.newLessonId();
      const next = newEnvelopes(head, now, deps);
      const created: JournalEvent = {
        ...next(),
        type: "lesson.created",
        data: {
          id,
          client_id: client.id,
          starts_at: start,
          duration,
          note: "",
        },
      };
      const isHeld = fields["held"] === "on" && start <= now + PANEL_DEFAULTS.holdAhead;
      const batch: NonEmpty<JournalEvent> = isHeld
        ? [
            created,
            { ...next(), type: "lesson.completed", data: { lesson_id: id, occurred_at: now } },
          ]
        : [created];
      const written = await deps.store.append(batch);
      if (!written.ok) {
        throw new Error(`saveLesson: ${refusal(written.error)}`);
      }
    });
    await prepare();
    await deps.onSaved();
    deps.goBack();
    return undefined;
  }

  async function openFor(client: ClientId): Promise<void> {
    await prepare(client);
    deps.openAbove();
  }

  return {
    actions: { newLesson, checkLessonTime },
    submits: { saveLesson },
    prepare: () => prepare(),
    openFor,
  };
}
