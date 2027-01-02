// The journal in IndexedDB, in a real browser: the same port as the journal
// in memory (store_test.ts), plus what only a database has — the records
// outlive the connection, each is read through the event codec, a lost
// connection is opened again. Each test has a database of its own and
// deletes it at the end.
import { client, device, HOUR, journal, MINUTE, T0 } from "../domain/fixture_test.ts";
import { fold } from "../domain/fold.ts";
import { type DeviceId, deviceId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import { listed, randomBatches, randomJournal } from "../domain/random_journal_test.ts";
import { assert, assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { deleteJournal, type Journal, openJournal } from "./journal_db.ts";

let databases = 0;

// A fresh database name for one test.
function dbName(): string {
  databases += 1;
  return `z4ka-test-${databases}-${Date.now()}`;
}

function fixedDevice(n: number): () => DeviceId {
  return () => {
    const id = deviceId(`00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`);
    if (!id.ok) {
      throw new Error("fixture device");
    }
    return id.value;
  };
}

function three(): readonly [JournalEvent, JournalEvent, JournalEvent] {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.client(3, "Каа");
  const [a, b, c] = j.events;
  if (a === undefined || b === undefined || c === undefined) {
    throw new Error("fixture");
  }
  return [a, b, c];
}

// Runs the test on a database of its own, deleted afterwards.
async function withDb(fn: (name: string) => Promise<void>): Promise<void> {
  const name = dbName();
  try {
    await fn(name);
  } finally {
    await deleteJournal(name);
  }
}

async function open(name: string, onOpen?: (db: IDBDatabase) => void): Promise<Journal> {
  return openJournal(
    name,
    onOpen === undefined
      ? { newDeviceId: fixedDevice(77) }
      : { newDeviceId: fixedDevice(77), onOpen },
  );
}

async function rejection(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  throw new Error("expected a rejection");
}

// Writes a record past the store, as an older or a broken writer would.
async function putRaw(name: string, record: unknown): Promise<void> {
  const req = indexedDB.open(name);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    const tx = db.transaction("events", "readwrite");
    tx.objectStore("events").put(record);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

test("journal db: a new database is empty and has its device", async () => {
  await withDb(async (name) => {
    const j = await open(name);
    assertEquals(await j.store.all(), []);
    assertEquals(j.device, fixedDevice(77)());
    j.close();
  });
});

test("journal db: the device is made once and kept", async () => {
  await withDb(async (name) => {
    const first = await openJournal(name, { newDeviceId: fixedDevice(1) });
    first.close();
    const again = await openJournal(name, { newDeviceId: fixedDevice(2) });
    assertEquals(again.device, fixedDevice(1)(), "the device of the first opening");
    again.close();
  });
});

test("journal db: appended events are read back after the connection closes", async () => {
  await withDb(async (name) => {
    const [a, b, c] = three();
    const j = await open(name);
    assertEquals(await j.store.append([a, b]), { ok: true, value: undefined });
    assertEquals(await j.store.append([c]), { ok: true, value: undefined });
    j.close();
    // What a reload does to the database: a new connection, a new store.
    const again = await open(name);
    assertEquals(await again.store.all(), [a, b, c]);
    again.close();
  });
});

// The port promises the order by `at` (src/shell/store.ts): neither the
// order of the ids nor that of the writes.
test("journal db: all() gives the events by their clock", async () => {
  await withDb(async (name) => {
    const j = journal();
    j.client(1, "Лань", { at: T0 + 3 * MINUTE });
    j.client(2, "Лев", { at: T0 + 1 * MINUTE });
    j.client(3, "Каа", { at: T0 + 2 * MINUTE });
    const [a, b, c] = j.events;
    if (a === undefined || b === undefined || c === undefined) {
      throw new Error("fixture");
    }
    const db = await open(name);
    for (const e of [a, b, c]) {
      assertEquals(await db.store.append([e]), { ok: true, value: undefined });
    }
    assertEquals(await db.store.all(), [b, c, a]);
    db.close();
  });
});

test("journal db: one known id refuses the whole batch", async () => {
  await withDb(async (name) => {
    const [a, b, c] = three();
    const j = await open(name);
    await j.store.append([a]);
    const refused = { ok: false, error: { kind: "duplicate", id: a.id } };
    assertEquals(await j.store.append([b, a, c]), refused);
    assertEquals(await j.store.append([b, c, { ...a, seq: 9 }]), refused);
    assertEquals(await j.store.all(), [a]);
    assertEquals(await j.store.append([b, c]), { ok: true, value: undefined });
    j.close();
  });
});

test("journal db: an id repeated inside the batch refuses the whole batch", async () => {
  await withDb(async (name) => {
    const [a, b, c] = three();
    const j = await open(name);
    await j.store.append([a]);
    assertEquals(await j.store.append([b, c, { ...b, seq: 9 }]), {
      ok: false,
      error: { kind: "duplicate", id: b.id },
    });
    assertEquals(await j.store.all(), [a]);
    j.close();
  });
});

test("journal db: a taken (dev, seq) refuses the whole batch", async () => {
  await withDb(async (name) => {
    const [a, b, c] = three();
    const j = await open(name);
    await j.store.append([a]);
    const clash = { ...c, seq: a.seq };
    assertEquals(await j.store.append([b, clash]), {
      ok: false,
      error: { kind: "seq", id: clash.id },
    });
    const inBatch = { ...c, seq: b.seq };
    assertEquals(await j.store.append([b, inBatch]), {
      ok: false,
      error: { kind: "seq", id: inBatch.id },
    });
    assertEquals(await j.store.all(), [a]);
    // The same number on another device is no clash.
    assertEquals(await j.store.append([{ ...b, dev: device("dev-b"), seq: a.seq }]), {
      ok: true,
      value: undefined,
    });
    j.close();
  });
});

test("journal db: an event the codec refuses is not written", async () => {
  await withDb(async (name) => {
    const [a, b] = three();
    const j = await open(name);
    const bad = { ...b, data: { ...b.data, alias: "" } };
    const message = await rejection(j.store.append([a, bad as JournalEvent]));
    assert(message.includes("data.alias"), message);
    assertEquals(await j.store.all(), []);
    j.close();
  });
});

test("journal db: every record is read through the codec, a bad one is an error with its path", async () => {
  await withDb(async (name) => {
    const [a, b] = three();
    const j = await open(name);
    await j.store.append([a]);
    j.close();
    await putRaw(name, { c: "", e: { ...b, data: { ...b.data, extra: 1 } } });
    const again = await open(name);
    const message = await rejection(again.store.all());
    assert(message.includes(b.id), message);
    assert(message.includes("data.extra"), message);
    again.close();
  });
});

test("journal db: a lost connection is opened again, for a read and for a write", async () => {
  await withDb(async (name) => {
    const [a, b, c] = three();
    const connections: IDBDatabase[] = [];
    const j = await open(name, (db) => connections.push(db));
    await j.store.append([a]);
    // As iOS does after the app was in the background: the connection is gone.
    connections.at(-1)?.close();
    assertEquals(await j.store.all(), [a], "a read on a closed connection");
    connections.at(-1)?.close();
    assertEquals(await j.store.append([b, c]), { ok: true, value: undefined }, "a write");
    assertEquals(await j.store.all(), [a, b, c]);
    assertEquals(connections.length, 3, "opened once and again twice");
    j.close();
  });
});

test("journal db: another version opening the database closes this connection", async () => {
  await withDb(async (name) => {
    const [a] = three();
    const connections: IDBDatabase[] = [];
    const j = await open(name, (db) => connections.push(db));
    await j.store.append([a]);
    // A newer app in another window: its upgrade must not wait for us.
    let blocked = false;
    const req = indexedDB.open(name, 99);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => {
        blocked = true;
        for (const c of connections) {
          c.close();
        }
      };
    });
    db.close();
    j.close();
    assertEquals(blocked, false, "the upgrade was blocked by the open connection");
  });
});

// How many events lie in the base with no owner.
async function ownerless(name: string): Promise<number> {
  const req = indexedDB.open(name);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    const n = db.transaction("events").objectStore("events").index("owner").count("");
    return await new Promise((resolve, reject) => {
      n.onsuccess = () => resolve(n.result);
      n.onerror = () => reject(n.error);
    });
  } finally {
    db.close();
  }
}

// The parts as they lie in the base, by client.
async function storedParts(name: string): Promise<unknown> {
  const req = indexedDB.open(name);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    const all = db.transaction("clients").objectStore("clients").getAll();
    return await new Promise((resolve, reject) => {
      all.onsuccess = () => resolve(all.result);
      all.onerror = () => reject(all.error);
    });
  } finally {
    db.close();
  }
}

test("journal db: the state kept batch by batch is the fold of the journal, and the rebuild keeps it", async () => {
  for (let seed = 1; seed <= 12; seed += 1) {
    await withDb(async (name) => {
      const events = randomJournal(seed, 90);
      const j = await open(name);
      for (const batch of randomBatches(events, seed * 7)) {
        const [first, ...rest] = batch;
        if (first !== undefined) {
          assertEquals((await j.store.append([first, ...rest])).ok, true, `seed ${seed}`);
        }
      }
      assertEquals(listed(await j.store.state()), listed(fold(events)), `seed ${seed}`);
      j.close();
      const kept = await storedParts(name);
      const again = await open(name);
      await again.rebuild();
      assertEquals(await storedParts(name), kept, `seed ${seed}: the rebuild changed the parts`);
      assertEquals(listed(await again.store.state()), listed(fold(events)), `seed ${seed}`);
      again.close();
    });
  }
});

test("journal db: voids that came before their target take effect when it comes", async () => {
  await withDb(async (name) => {
    const fx = journal();
    fx.client(1, "Лань");
    const kept = fx.lesson(1, 1, T0 + HOUR);
    const gone = fx.lesson(2, 1, T0 + 2 * HOUR);
    const v = fx.voided(kept);
    fx.voided(v);
    fx.voided(gone);
    const [client, first, second, ...voids] = fx.events;
    assert(client !== undefined && first !== undefined && second !== undefined, "fixture");
    const j = await open(name);
    // From another device, the voids first: none has an owner yet.
    for (const e of voids) {
      await j.store.append([e]);
    }
    await j.store.append([client]);
    assertEquals((await j.store.state()).lessons.size, 0);
    assertEquals(await ownerless(name), voids.length);
    await j.store.append([first, second]);
    assertEquals(await ownerless(name), 0, "the voids got their owner when the lessons came");
    const lessons = [...(await j.store.state()).lessons.keys()];
    assertEquals(lessons, [...fold(fx.events).lessons.keys()]);
    assertEquals(lessons.length, 1, "lesson 1 back (its void voided), lesson 2 voided");
    j.close();
  });
});

test("journal db: the head is the largest moment and one past the device's own number", async () => {
  await withDb(async (name) => {
    const j = await open(name);
    const dev = device("dev-a");
    assertEquals(await j.store.head(dev), { last: null, seq: 1 });
    const fx = journal();
    fx.client(1, "Лань", { at: T0 + HOUR });
    fx.client(2, "Лев", { dev: "dev-b", at: T0 + 2 * HOUR });
    fx.client(3, "Каа", { at: T0 });
    const [a, b, c] = fx.events;
    assert(a !== undefined && b !== undefined && c !== undefined, "fixture");
    await j.store.append([a, b, c]);
    assertEquals(await j.store.head(dev), { last: (T0 + 2 * HOUR) * 1024, seq: 4 });
    assertEquals(await j.store.head(device("dev-b")), { last: (T0 + 2 * HOUR) * 1024, seq: 3 });
    j.close();
  });
});

test("journal db: a base of version 1 starts again empty, with a new device", async () => {
  await withDb(async (name) => {
    const [a] = three();
    const req = indexedDB.open(name, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("meta", { keyPath: "k" }).put({ k: "device", v: fixedDevice(5)() });
      db.createObjectStore("events", { keyPath: "id" }).put(a);
    };
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    old.close();
    const j = await open(name);
    assertEquals(await j.store.all(), []);
    assertEquals(j.device, fixedDevice(77)());
    assertEquals((await j.store.state()).clients.size, 0);
    j.close();
  });
});

// The schema of versions 2 and 3 is the same but for what the parts hold: a
// part without the events of its blocks and payments, or without the status of
// its client, is made again from the journal.
for (const version of [2, 3]) {
  test(`journal db: a base of version ${version} keeps its journal and its device, the state is made again`, async () => {
    await withDb(async (name) => {
      const j = journal();
      j.client(1, "Лань");
      j.block(1, 1, 5, T0);
      j.paid(1, 1, 1, 5);
      const req = indexedDB.open(name, version);
      req.onupgradeneeded = () => {
        const db = req.result;
        db.createObjectStore("meta", { keyPath: "k" }).put({ k: "device", v: fixedDevice(5)() });
        const events = db.createObjectStore("events", { keyPath: "e.id" });
        events.createIndex("devseq", ["e.dev", "e.seq"], { unique: true });
        events.createIndex("at", "e.at");
        events.createIndex("owner", "c");
        events.createIndex("made", "k");
        const owner = client(1);
        for (const e of j.events) {
          events.put({ c: owner, ...(e.type === "payment.recorded" ? { k: e.data.id } : {}), e });
        }
        const stale = { client: owner, recent: null, clients: [], blocks: [], lessons: [] };
        db.createObjectStore("clients", { keyPath: "client" }).put({ ...stale, payments: [] });
      };
      const old = await new Promise<IDBDatabase>((resolve, reject) => {
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      old.close();
      const now = await open(name);
      assertEquals(now.device, fixedDevice(5)());
      assertEquals((await now.store.all()).length, 3);
      assertEquals(listed(await now.store.state()), listed(fold(j.events)));
      now.close();
    });
  });
}

test("journal db: an upgrade over a journal that does not read fails and leaves the base as it was", async () => {
  await withDb(async (name) => {
    const req = indexedDB.open(name, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("meta", { keyPath: "k" }).put({ k: "device", v: fixedDevice(5)() });
      db.createObjectStore("events", { keyPath: "e.id" }).put({ c: "", e: { id: "broken" } });
      db.createObjectStore("clients", { keyPath: "client" });
    };
    const old = await new Promise<IDBDatabase>((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    old.close();
    let message = "";
    try {
      (await open(name)).close();
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    assertEquals(message.startsWith("journal record broken"), true, message);
    const kept = (await indexedDB.databases()).find((d) => d.name === name);
    assertEquals(kept?.version, 2);
  });
});
