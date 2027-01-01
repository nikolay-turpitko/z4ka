// The journal port: the shell reads and appends journal events through it and
// knows nothing of the storage behind. An append writes the events and the
// state they change together; the screens read the state, not the journal
// (the state by client, src/domain/parts.ts).
//
// Two implementations: the journal in memory (tests, and nothing survives a
// reload) and in IndexedDB (src/shell/journal_db.ts), which the page uses.
import { decodeEvent, type Path } from "../domain/event_codec.ts";
import type { State } from "../domain/fold.ts";
import { type Owners, ownersOf } from "../domain/fold.ts";
import type { Hlc } from "../domain/hlc.brand.ts";
import type { ClientId, DeviceId, EventId, LessonId, PaymentId } from "../domain/ids.brand.ts";
import type { JournalEvent, NonEmpty } from "../domain/journal.ts";
import { lastAt } from "../domain/journal.ts";
import { type ClientPart, clientPart, mergeParts } from "../domain/parts.ts";
import { err, ok, type Result } from "../domain/result.ts";

// An event id is written once: a repeated event (another device, a second
// import) makes no second copy. The number of an event
// on its device is its own too: "seq" — another event already has this
// (dev, seq). `id` is the first event of
// the batch that clashes with the journal or with an event before it.
export type AppendError =
  | { readonly kind: "duplicate"; readonly id: EventId }
  | { readonly kind: "seq"; readonly id: EventId };

// The words of a refusal for a program error.
export function refusal(error: AppendError): string {
  return error.kind === "duplicate"
    ? `event ${error.id} is already in the journal`
    : `event ${error.id} takes a (dev, seq) another event has`;
}

// Where the next own event goes (src/shell/envelope.ts): `last` — the largest
// moment in the journal, null for an empty one; `seq` — one past the largest
// number of the device.
export type Head = { readonly last: Hlc | null; readonly seq: number };

export type JournalStore = {
  // All the events or none, with the state of the clients they touch: what
  // one form writes is one record (a block and its payment), and a duplicate
  // refuses the whole batch.
  append(events: NonEmpty<JournalEvent>): Promise<Result<void, AppendError>>;
  // All events; the order is the implementation's (the fold sorts them
  // itself): in memory — the order of appending, in IndexedDB — by `at`.
  all(): Promise<readonly JournalEvent[]>;
  // The state of the base, as the fold of all events gives it.
  state(): Promise<State>;
  head(device: DeviceId): Promise<Head>;
};

// An event the codec refuses is never written: the journal could not read it
// back. A program error, so it throws.
export function checkEvent(e: JournalEvent): void {
  const read = decodeEvent(e);
  if (!read.ok) {
    throw new Error(
      `journal: event ${e.id} is not a valid event: ${pathText(read.error.path)}: ${JSON.stringify(read.error.error)}`,
    );
  }
}

// ["data", "parts", 1, "amount"] → data.parts[1].amount
export function pathText(path: Path): string {
  let out = "";
  for (const step of path) {
    out += typeof step === "number" ? `[${step}]` : out === "" ? step : `.${step}`;
  }
  return out;
}

// The key of (dev, seq): a device id has no ":".
export function devSeqKey(e: JournalEvent): string {
  return `${e.dev}:${e.seq}`;
}

// The first event of the batch that clashes with the journal (`has`) or with
// an event before it in the batch; null — the batch can be written.
export function batchClash(
  batch: readonly JournalEvent[],
  has: { readonly id: (id: EventId) => boolean; readonly devSeq: (e: JournalEvent) => boolean },
): AppendError | null {
  const ids = new Set<EventId>();
  const devSeqs = new Set<string>();
  for (const e of batch) {
    if (has.id(e.id) || ids.has(e.id)) {
      return { kind: "duplicate", id: e.id };
    }
    if (has.devSeq(e) || devSeqs.has(devSeqKey(e))) {
      return { kind: "seq", id: e.id };
    }
    ids.add(e.id);
    devSeqs.add(devSeqKey(e));
  }
  return null;
}

// A write, in memory and in IndexedDB alike. The owners of the batch and of
// the events kept with no owner (`orphans`), found among them and then in
// the journal before the batch (`before`): an orphan gets its owner when the
// batch brings what it names. Then every client that got an event this way
// is folded again from its own events (clientPart).
export function batchOwners(
  batch: readonly JournalEvent[],
  orphans: readonly JournalEvent[],
  before: Owners,
): ReadonlyMap<EventId, ClientId | null> {
  return ownersOf([...batch, ...orphans], before);
}

// The clients whose part the batch changes.
export function touched(owners: ReadonlyMap<EventId, ClientId | null>): ReadonlySet<ClientId> {
  const out = new Set<ClientId>();
  for (const owner of owners.values()) {
    if (owner !== null) {
      out.add(owner);
    }
  }
  return out;
}

export function memoryStore(seed: readonly JournalEvent[] = []): JournalStore {
  const events: JournalEvent[] = [];
  const ids = new Set<EventId>();
  const devSeqs = new Set<string>();
  const owners = new Map<EventId, ClientId | null>();
  const lessons = new Map<LessonId, ClientId>();
  const payments = new Map<PaymentId, ClientId>();
  const byClient = new Map<ClientId, JournalEvent[]>();
  const orphans: JournalEvent[] = [];
  const parts = new Map<ClientId, ClientPart>();
  const has = {
    id: (id: EventId) => ids.has(id),
    devSeq: (e: JournalEvent) => devSeqs.has(devSeqKey(e)),
  };
  const before: Owners = {
    lesson: (id) => lessons.get(id) ?? null,
    payment: (id) => payments.get(id) ?? null,
    event: (id) => owners.get(id) ?? null,
  };
  const add = (batch: readonly JournalEvent[]): void => {
    const found = batchOwners(batch, orphans, before);
    const waiting = orphans.splice(0);
    for (const e of batch) {
      ids.add(e.id);
      devSeqs.add(devSeqKey(e));
      events.push(e);
      if (e.type === "lesson.created" && !lessons.has(e.data.id)) {
        lessons.set(e.data.id, e.data.client_id);
      }
      if (e.type === "payment.recorded" && !payments.has(e.data.id)) {
        payments.set(e.data.id, e.data.client_id);
      }
    }
    for (const e of [...batch, ...waiting]) {
      const owner = found.get(e.id) ?? null;
      owners.set(e.id, owner);
      if (owner === null) {
        orphans.push(e);
      } else {
        byClient.set(owner, [...(byClient.get(owner) ?? []), e]);
      }
    }
    for (const client of touched(found)) {
      parts.set(client, clientPart(client, byClient.get(client) ?? []));
    }
  };
  const clash = batchClash(seed, has);
  if (clash !== null) {
    throw new Error(`memoryStore: the seed repeats event ${clash.id} (${clash.kind})`);
  }
  add(seed);
  return {
    append(batch) {
      for (const e of batch) {
        checkEvent(e);
      }
      const refused = batchClash(batch, has);
      if (refused !== null) {
        return Promise.resolve(err(refused));
      }
      add(batch);
      return Promise.resolve(ok(undefined));
    },
    all() {
      return Promise.resolve([...events]);
    },
    state() {
      return Promise.resolve(mergeParts(parts.values()));
    },
    head(device) {
      return Promise.resolve(headOf(events, device));
    },
  };
}

// The head of a journal held whole.
export function headOf(events: readonly JournalEvent[], device: DeviceId): Head {
  let seq = 0;
  for (const e of events) {
    if (e.dev === device && e.seq > seq) {
      seq = e.seq;
    }
  }
  return { last: lastAt(events), seq: seq + 1 };
}
