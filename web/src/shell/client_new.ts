// The «Новый клиент» screen: checks the alias and the notes by the domain
// rules, counts the characters near the limit, writes client.created to the
// journal and goes back. The text is never trimmed or cleaned: what the
// master typed is what is written. Words come from the
// catalog in the markup; the view carries flags and numbers.
import type { Action, ActionContext, Fields, Submit } from "../bind/bind.ts";
import type { ClientId } from "../domain/ids.brand.ts";
import {
  ALIAS_MAX,
  checkAlias,
  checkNotes,
  NOTES_MAX,
  type TextErrorKind,
  textCounter,
} from "../domain/text.ts";
import type { Time } from "../domain/time.brand.ts";
import { type EnvelopeDeps, newEnvelope } from "./envelope.ts";
import type { CatalogErrors, CatalogKey } from "./i18n.ts";
import type { Serial } from "./serial.ts";
import { type JournalStore, refusal } from "./store.ts";

// The counter of one field: shown when a tenth of the limit or less is left,
// red past the limit.
export type CounterView = {
  readonly isShown: boolean;
  readonly isOver: boolean;
  readonly used: number;
  readonly max: number;
};

export type ClientNewView = { readonly alias: CounterView; readonly notes: CounterView };

export type ClientNewDeps = EnvelopeDeps & {
  readonly store: JournalStore;
  // The page's one queue of writes (src/shell/serial.ts).
  readonly writes: Serial;
  readonly now: () => Time;
  readonly newClientId: () => ClientId;
  readonly onSaved: () => Promise<void>;
  readonly goBack: () => void;
  readonly show: (view: ClientNewView) => void;
};

function counter(value: string, max: number): CounterView {
  const used = textCounter(value, max);
  if (used === null) {
    return { isShown: false, isOver: false, used: 0, max };
  }
  return { isShown: true, isOver: used > max, used, max };
}

// The catalog key of a check failure: the length has a word per field, every
// other kind has its own.
function errorKey(kind: TextErrorKind, tooLong: CatalogKey): CatalogKey {
  switch (kind) {
    case "too_long":
      return tooLong;
    case "empty":
    case "newline":
    case "control":
    case "bidi":
    case "separator":
    case "surrogate":
    case "noncharacter":
      return `clientNew.error.${kind}`;
  }
}

export function clientNewScreen(deps: ClientNewDeps): {
  readonly initial: ClientNewView;
  readonly actions: Readonly<Record<"countAlias" | "countNotes", Action>>;
  readonly submits: Readonly<Record<"saveClient", Submit>>;
  // The counters back to empty fields, after the page reset the form.
  reset(): void;
} {
  const initial: ClientNewView = {
    alias: counter("", ALIAS_MAX),
    notes: counter("", NOTES_MAX),
  };
  let view: ClientNewView = initial;

  // The field the counter belongs to; any other element is a program error.
  function textOf(ctx: ActionContext): string {
    const el = ctx.element;
    if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
      throw new Error("count: used outside a text field");
    }
    return el.value;
  }

  function countAlias(ctx: ActionContext): void {
    view = { alias: counter(textOf(ctx), ALIAS_MAX), notes: view.notes };
    deps.show(view);
  }

  function countNotes(ctx: ActionContext): void {
    view = { alias: view.alias, notes: counter(textOf(ctx), NOTES_MAX) };
    deps.show(view);
  }

  // `saveClient`: the form is checked whole at every submit; a field with a
  // failure keeps its message until the master edits it (bind).
  async function save(fields: Fields, ctx: ActionContext): Promise<CatalogErrors | undefined> {
    const form = ctx.element;
    if (!(form instanceof HTMLFormElement)) {
      throw new Error("saveClient: used outside a <form>");
    }
    const alias = fields["alias"] ?? "";
    const notes = fields["notes"] ?? "";
    const aliasCheck = checkAlias(alias);
    const notesCheck = checkNotes(notes);
    const errors: Record<string, CatalogKey> = {};
    if (!aliasCheck.ok) {
      errors["alias"] = errorKey(aliasCheck.error.kind, "clientNew.error.aliasTooLong");
    }
    if (!notesCheck.ok) {
      errors["notes"] = errorKey(notesCheck.error.kind, "clientNew.error.notesTooLong");
    }
    if (!aliasCheck.ok || !notesCheck.ok) {
      return errors;
    }
    await deps.writes(async () => {
      const head = await deps.store.head(deps.device);
      const now = deps.now();
      const written = await deps.store.append([
        {
          ...newEnvelope(head, now, deps),
          type: "client.created",
          data: { id: deps.newClientId(), alias, notes },
        },
      ]);
      if (!written.ok) {
        throw new Error(`saveClient: ${refusal(written.error)}`);
      }
    });
    form.reset();
    view = initial;
    deps.show(initial);
    await deps.onSaved();
    deps.goBack();
    return undefined;
  }

  return {
    initial,
    actions: { countAlias, countNotes },
    submits: { saveClient: save },
    reset: () => {
      view = initial;
      deps.show(initial);
    },
  };
}
