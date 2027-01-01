// The state by client: the base keeps the folded state of each
// client apart. The fold never
// crosses clients — the oldest block first, the backfill and the voids all
// stay within one client — so the state of a client is the fold of its own
// events, and a write folds again only the clients it touches.
//
// An event with no owner names what the journal does not have (a completion
// of a lesson that has not come from the other device yet, a void of an
// unknown event): it changes nothing, so no client's fold takes it, until the
// journal gets what it names and the event gets that owner (ownersOf).

import {
  type BlockState,
  type ClientState,
  foldWithOrigins,
  type LessonState,
  ownersOf,
  type PaymentState,
  type State,
} from "./fold.ts";
import type { ClientId } from "./ids.brand.ts";
import { type EventKey, eventOrder, type JournalEvent } from "./journal.ts";

// An entry of the state and the place of the event that made it.
export type Placed<T> = { readonly o: EventKey; readonly v: T };

// One client's share of the state. `recent`: its last event (State.recent),
// null when none is its own. `clients` holds the client itself, or nothing
// when its creation is voided; the rest — its blocks, lessons and payments.
export type ClientPart = {
  readonly client: ClientId;
  readonly recent: EventKey | null;
  readonly clients: readonly Placed<ClientState>[];
  readonly blocks: readonly Placed<BlockState>[];
  readonly lessons: readonly Placed<LessonState>[];
  readonly payments: readonly Placed<PaymentState>[];
};

function placed<T extends { readonly id: string }>(
  entries: ReadonlyMap<string, T>,
  origins: ReadonlyMap<string, EventKey>,
  mine: (v: T) => boolean,
): readonly Placed<T>[] {
  const out: Placed<T>[] = [];
  for (const v of entries.values()) {
    if (!mine(v)) {
      continue;
    }
    const o = origins.get(v.id);
    if (o === undefined) {
      throw new Error(`parts: no origin for ${v.id}`);
    }
    out.push({ o, v });
  }
  return out;
}

// The part of `client` folded from its own events. Entries of another client
// in `events` are left out.
export function clientPart(client: ClientId, events: readonly JournalEvent[]): ClientPart {
  const { state, origins } = foldWithOrigins(events);
  const own = (v: { readonly client: ClientId }): boolean => v.client === client;
  return {
    client,
    recent: state.recent.get(client) ?? null,
    clients: placed(state.clients, origins.clients, (c) => c.id === client),
    blocks: placed(state.blocks, origins.blocks, own),
    lessons: placed(state.lessons, origins.lessons, own),
    payments: placed(state.payments, origins.payments, own),
  };
}

// The parts of all clients folded from the whole journal: the rebuild for
// repair and for the check that what was kept equals what the journal gives.
// `owners` — the owner of each event, null for none, as the writes record
// them.
export function partsOf(events: readonly JournalEvent[]): {
  readonly parts: ReadonlyMap<ClientId, ClientPart>;
  readonly owners: ReadonlyMap<string, ClientId | null>;
} {
  const owners = ownersOf(events);
  const byClient = new Map<ClientId, JournalEvent[]>();
  for (const e of events) {
    const owner = owners.get(e.id) ?? null;
    if (owner === null) {
      continue;
    }
    const list = byClient.get(owner);
    if (list === undefined) {
      byClient.set(owner, [e]);
    } else {
      list.push(e);
    }
  }
  const parts = new Map<ClientId, ClientPart>();
  for (const [client, own] of byClient) {
    parts.set(client, clientPart(client, own));
  }
  return { parts, owners };
}

function merged<K, T extends { readonly id: K }>(
  lists: readonly (readonly Placed<T>[])[],
): ReadonlyMap<K, T> {
  const all = lists.flat().sort((a, b) => eventOrder(a.o, b.o));
  const out = new Map<K, T>();
  for (const { v } of all) {
    // The same id in two clients comes only from forged events; the first
    // creation wins, as in the fold.
    if (!out.has(v.id)) {
      out.set(v.id, v);
    }
  }
  return out;
}

// The state of the whole base from the parts of its clients: each map in the
// order of the journal, as the fold of all events gives it.
export function mergeParts(parts: Iterable<ClientPart>): State {
  const list = [...parts];
  const recent = new Map<ClientId, EventKey>();
  for (const p of list) {
    if (p.recent !== null) {
      recent.set(p.client, p.recent);
    }
  }
  return {
    clients: merged(list.map((p) => p.clients)),
    blocks: merged(list.map((p) => p.blocks)),
    lessons: merged(list.map((p) => p.lessons)),
    payments: merged(list.map((p) => p.payments)),
    recent,
  };
}
