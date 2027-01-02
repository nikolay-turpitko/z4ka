// The journal and the state in IndexedDB, behind the port of
// src/shell/store.ts. The rules and the schema:
//
// - One database for everything (src/shell/base.ts): the master's clients and
//   the example's; «Стереть все данные» deletes it whole.
// - Schema version 4: "meta" (key "k") holds the device of this copy of the
//   storage, {k: "device", v: DeviceId}, made once in the transaction that
//   creates the database. "events" (key "e.id") holds {c, k?, e}: the event
//   `e` as it is, its owner `c` (a client id, "" — none yet: ownersOf) and,
//   for a lesson or a payment it creates, its id `k`; indexes "devseq" on
//   [e.dev, e.seq] (unique), "at" on e.at, "owner" on c, "made" on k.
//   "clients" (key "client") holds the state by client: one ClientPart each
//   (src/domain/parts.ts). Versions 2 and 3 have the same stores, but the
//   parts of 2 lack the events of the blocks and the payments, and those of 3
//   the status of the client: the upgrade makes the state again from the
//   journal and keeps the rest. Version 1 had no state: its
//   stores are dropped and the base starts empty (its data was made up).
// - A batch is written in one transaction, durability "strict": all or
//   nothing; a known id or a taken (dev, seq) refuses all of it. In the same
//   transaction the owners of the batch and of the events still without one
//   are found, the events of each client they touch are read and folded
//   again with them, and its part is put: only IndexedDB requests and plain
//   code run inside, nothing else is awaited.
// - Every event is read through decodeEvent and checked by it before it is
//   written: a record the codec refuses is an error with its path, nothing is
//   dropped or repaired. The parts are not: only this code writes them, and
//   rebuild() makes them again from the journal.
// - A lost connection (iOS after the background, a closed database) is opened
//   again once per operation. Another window upgrading or deleting the
//   database closes this connection for good, so it is not blocked: opening
//   again would make a new empty database under a deleted one, so the
//   journal refuses everything after it and tells the page (onGone).
//
// No wrapper library: the few requests here are promised by hand.
import { decodeEvent } from "../domain/event_codec.ts";
import type { Owners } from "../domain/fold.ts";
import {
  type ClientId,
  type DeviceId,
  deviceId,
  type EventId,
  type LessonId,
  type PaymentId,
} from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import { type ClientPart, clientPart, mergeParts, partsOf } from "../domain/parts.ts";
import { err, ok } from "../domain/result.ts";
import {
  batchClash,
  batchOwners,
  checkEvent,
  devSeqKey,
  type Head,
  type JournalStore,
  pathText,
  touched,
} from "./store.ts";

export const SCHEMA_VERSION = 4;

const META = "meta";
const EVENTS = "events";
const CLIENTS = "clients";
const DEV_SEQ = "devseq";
const AT = "at";
const OWNER = "owner";
const MADE = "made";
const DEVICE_KEY = "device";
// The owner of an event no client is known for yet.
const NO_OWNER = "";

// A record of "events".
type EventRecord = {
  readonly c: ClientId | typeof NO_OWNER;
  readonly k?: LessonId | PaymentId;
  readonly e: JournalEvent;
};

function eventRecord(e: JournalEvent, owner: ClientId | null): EventRecord {
  const c = owner ?? NO_OWNER;
  switch (e.type) {
    case "lesson.created":
    case "payment.recorded":
      return { c, k: e.data.id, e };
    default:
      return { c, e };
  }
}

export type Journal = {
  readonly store: JournalStore;
  // The device of this copy of the storage: the `dev` of its own events.
  readonly device: DeviceId;
  // Makes the state again from the journal, the owners of the events too, in
  // one transaction: the repair, and the check that the kept state is what
  // the journal gives.
  rebuild(): Promise<void>;
  // Closes the connection for good: the store refuses everything after it.
  close(): void;
};

export type JournalOptions = {
  // The device of a new database (a UUIDv4 from the page).
  readonly newDeviceId: () => DeviceId;
  // Each connection opened, the first and those opened again (tests).
  readonly onOpen?: (db: IDBDatabase) => void;
  // Another window upgraded or deleted the database: this journal is closed
  // (the page reloads).
  readonly onGone?: () => void;
};

function done(req: IDBRequest): Promise<unknown> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException("transaction aborted", "AbortError"));
    tx.onerror = () => undefined;
  });
}

// The connection is gone, not the operation wrong: worth opening again.
function isLost(e: unknown): boolean {
  return e instanceof DOMException && (e.name === "InvalidStateError" || e.name === "UnknownError");
}

// The field of a stored record, or undefined.
function field(record: unknown, name: string): unknown {
  return typeof record === "object" && record !== null ? Reflect.get(record, name) : undefined;
}

function decoded(record: unknown): JournalEvent {
  const stored = field(record, "e");
  const event = decodeEvent(stored);
  if (!event.ok) {
    const id = String(field(stored, "id") ?? "?");
    throw new Error(
      `journal record ${id}: ${pathText(event.error.path)}: ${JSON.stringify(event.error.error)}`,
    );
  }
  return event.value;
}

function decodedAll(records: unknown): readonly JournalEvent[] {
  if (!Array.isArray(records)) {
    throw new Error("journal db: getAll gave no array");
  }
  return records.map(decoded);
}

// The owner a record names; null — none.
function ownerIn(record: unknown): ClientId | null {
  const c = field(record, "c");
  return typeof c === "string" && c !== NO_OWNER ? (c as ClientId) : null;
}

// A part as it was put: only this code writes them, so the form is trusted
// past the key (the module comment).
function partOf(record: unknown): ClientPart {
  if (typeof field(record, "client") !== "string") {
    throw new Error(`journal db: a broken state record: ${JSON.stringify(record)}`);
  }
  return record as ClientPart;
}

// The value at the first place of a cursor, or undefined.
function firstValue(req: IDBRequest<IDBCursorWithValue | null>): Promise<unknown> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result?.value);
    req.onerror = () => reject(req.error);
  });
}

function connect(name: string, newDeviceId: () => DeviceId): Promise<IDBDatabase> {
  const req = indexedDB.open(name, SCHEMA_VERSION);
  let upgrading: Promise<void> = Promise.resolve();
  req.onupgradeneeded = (e) => {
    const db = req.result;
    if (e.oldVersion < 2) {
      // Version 1 kept only the journal; its data is made up and goes, the
      // device with it.
      for (const old of [...db.objectStoreNames]) {
        db.deleteObjectStore(old);
      }
      db.createObjectStore(META, { keyPath: "k" }).put({ k: DEVICE_KEY, v: newDeviceId() });
      const events = db.createObjectStore(EVENTS, { keyPath: "e.id" });
      events.createIndex(DEV_SEQ, ["e.dev", "e.seq"], { unique: true });
      events.createIndex(AT, "e.at");
      events.createIndex(OWNER, "c");
      events.createIndex(MADE, "k");
      db.createObjectStore(CLIENTS, { keyPath: "client" });
    } else if (e.oldVersion < SCHEMA_VERSION) {
      upgrading = upgradeState(req.transaction);
      // A failure aborts the upgrade: the open fails and the base stays as
      // it was; the error itself is thrown below.
      upgrading.catch(() => undefined);
    }
  };
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      const failed = req.error;
      upgrading.then(() => reject(failed), reject);
    };
  });
}

// Makes the state again inside the transaction of an upgrade; a journal that
// does not read aborts it.
async function upgradeState(tx: IDBTransaction | null): Promise<void> {
  if (tx === null) {
    throw new Error("journal db: an upgrade without its transaction");
  }
  try {
    await remake(tx);
  } catch (e) {
    tx.abort();
    throw e;
  }
}

// Folds the whole journal again in `tx`: the owners of the events and the
// part of each client.
async function remake(tx: IDBTransaction): Promise<void> {
  const events = tx.objectStore(EVENTS);
  const all = decodedAll(await done(events.getAll()));
  const { parts, owners } = partsOf(all);
  for (const e of all) {
    events.put(eventRecord(e, owners.get(e.id) ?? null));
  }
  const clients = tx.objectStore(CLIENTS);
  clients.clear();
  for (const part of parts.values()) {
    clients.put(part);
  }
}

async function readDevice(db: IDBDatabase): Promise<DeviceId> {
  const record = await done(db.transaction(META).objectStore(META).get(DEVICE_KEY));
  const raw = typeof record === "object" && record !== null ? Reflect.get(record, "v") : undefined;
  const id = deviceId(typeof raw === "string" ? raw : "");
  if (!id.ok) {
    throw new Error(`journal db: the device record is broken: ${JSON.stringify(record)}`);
  }
  return id.value;
}

// The owners of what the batch names, from the journal before it: the
// lessons and payments its completions and changes name, the events its
// voids name.
async function ownersBefore(
  events: IDBObjectStore,
  batch: readonly JournalEvent[],
): Promise<Owners> {
  const made = events.index(MADE);
  const lessons = new Map<LessonId, ClientId | null>();
  const payments = new Map<PaymentId, ClientId | null>();
  const voided = new Map<EventId, ClientId | null>();
  await Promise.all(
    batch.map(async (e) => {
      switch (e.type) {
        case "lesson.completed":
          lessons.set(e.data.lesson_id, ownerIn(await done(made.get(e.data.lesson_id))));
          break;
        case "payment.changed":
          payments.set(e.data.payment_id, ownerIn(await done(made.get(e.data.payment_id))));
          break;
        case "event.voided":
          voided.set(e.data.event_id, ownerIn(await done(events.get(e.data.event_id))));
          break;
        default:
          break;
      }
    }),
  );
  return {
    lesson: (id) => lessons.get(id) ?? null,
    payment: (id) => payments.get(id) ?? null,
    event: (id) => voided.get(id) ?? null,
  };
}

// Opens (or creates) the journal of this name.
export async function openJournal(name: string, options: JournalOptions): Promise<Journal> {
  let current: IDBDatabase | null = null;
  let closed = false;

  async function open(): Promise<IDBDatabase> {
    const db = await connect(name, options.newDeviceId);
    db.onversionchange = () => {
      db.close();
      if (current === db) {
        current = null;
      }
      if (!closed) {
        closed = true;
        options.onGone?.();
      }
    };
    db.onclose = () => {
      if (current === db) {
        current = null;
      }
    };
    current = db;
    options.onOpen?.(db);
    return db;
  }

  // Runs f on the connection; a lost one is opened again and f runs once more.
  // A transaction that failed this way was not committed, so the retry
  // writes nothing twice.
  async function withDb<T>(f: (db: IDBDatabase) => Promise<T>): Promise<T> {
    if (closed) {
      throw new Error(`journal db ${name}: closed`);
    }
    try {
      return await f(current ?? (await open()));
    } catch (e) {
      if (!isLost(e)) {
        throw e;
      }
      current = null;
      return f(await open());
    }
  }

  const device = await withDb(readDevice);

  const store: JournalStore = {
    async append(batch) {
      for (const e of batch) {
        checkEvent(e);
      }
      return withDb(async (db) => {
        const tx = db.transaction([EVENTS, CLIENTS], "readwrite", { durability: "strict" });
        const committed = finished(tx);
        const events = tx.objectStore(EVENTS);
        const bySeq = events.index(DEV_SEQ);
        const byOwner = events.index(OWNER);
        // One round to the base for the clash checks and the events still
        // without an owner: each round inside the transaction costs.
        const [known, orphans] = await Promise.all([
          Promise.all(
            batch.map((e) =>
              Promise.all([done(events.getKey(e.id)), done(bySeq.getKey([e.dev, e.seq]))]),
            ),
          ),
          done(byOwner.getAll(NO_OWNER)),
        ]);
        const ids = new Set<EventId>();
        const devSeqs = new Set<string>();
        batch.forEach((e, i) => {
          const [id, seq] = known[i] ?? [undefined, undefined];
          if (id !== undefined) {
            ids.add(e.id);
          }
          if (seq !== undefined) {
            devSeqs.add(devSeqKey(e));
          }
        });
        const clash = batchClash(batch, {
          id: (id) => ids.has(id),
          devSeq: (e) => devSeqs.has(devSeqKey(e)),
        });
        if (clash !== null) {
          tx.abort();
          await committed.catch(() => undefined);
          return err(clash);
        }
        const waiting = decodedAll(orphans);
        const before = await ownersBefore(events, [...batch, ...waiting]);
        const owners = batchOwners(batch, waiting, before);
        const clients = [...touched(owners)];
        const kept = await Promise.all(clients.map((c) => done(byOwner.getAll(c))));
        const parts = tx.objectStore(CLIENTS);
        clients.forEach((c, i) => {
          const fresh = [...batch, ...waiting].filter((e) => owners.get(e.id) === c);
          parts.put(clientPart(c, [...decodedAll(kept[i]), ...fresh]));
        });
        for (const e of waiting) {
          const owner = owners.get(e.id) ?? null;
          if (owner !== null) {
            events.put(eventRecord(e, owner));
          }
        }
        for (const e of batch) {
          events.add(eventRecord(e, owners.get(e.id) ?? null));
        }
        await committed;
        return ok(undefined);
      });
    },
    all() {
      return withDb(async (db) =>
        decodedAll(await done(db.transaction(EVENTS).objectStore(EVENTS).index(AT).getAll())),
      );
    },
    state() {
      return withDb(async (db) => {
        const records = await done(db.transaction(CLIENTS).objectStore(CLIENTS).getAll());
        if (!Array.isArray(records)) {
          throw new Error("journal db: getAll gave no array");
        }
        return mergeParts(records.map(partOf));
      });
    },
    head(dev) {
      return withDb(async (db): Promise<Head> => {
        const events = db.transaction(EVENTS).objectStore(EVENTS);
        const [last, own] = await Promise.all([
          firstValue(events.index(AT).openCursor(null, "prev")),
          firstValue(
            events
              .index(DEV_SEQ)
              .openCursor(IDBKeyRange.bound([dev, -Infinity], [dev, Infinity]), "prev"),
          ),
        ]);
        return {
          last: last === undefined ? null : decoded(last).at,
          seq: own === undefined ? 1 : decoded(own).seq + 1,
        };
      });
    },
  };

  async function rebuild(): Promise<void> {
    await withDb(async (db) => {
      const tx = db.transaction([EVENTS, CLIENTS], "readwrite", { durability: "strict" });
      const committed = finished(tx);
      await remake(tx);
      await committed;
    });
  }

  return {
    store,
    device,
    rebuild,
    close() {
      closed = true;
      current?.close();
      current = null;
    },
  };
}

// Deletes the database. A connection of this page closed just before may
// still finish its transaction: the browser then reports "blocked" and
// deletes once it is done, so blocked is waited out, not an error.
export function deleteJournal(name: string): Promise<void> {
  const req = indexedDB.deleteDatabase(name);
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}
