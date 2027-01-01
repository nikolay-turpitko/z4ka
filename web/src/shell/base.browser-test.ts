// One base for everything: the
// example is written into the same base as the master's own clients, they
// live side by side, and «Стереть все данные» deletes the whole base, so the
// next start is empty again with a new device.
import { client, journal, ms, T0, uuid } from "../domain/fixture_test.ts";
import { type DeviceId, deviceId, eventId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import { assert, assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { eraseBase, openBase, writeExample } from "./base.ts";
import { demoJournal } from "./demo.ts";
import { newEnvelope } from "./envelope.ts";
import { deleteJournal, openJournal } from "./journal_db.ts";

let bases = 0;

function baseName(): string {
  bases += 1;
  return `z4ka-test-base-${bases}-${Date.now()}`;
}

let devices = 0;

function newDeviceId(): DeviceId {
  devices += 1;
  const id = deviceId(`00000000-0000-4000-8000-${(5000 + devices).toString(16).padStart(12, "0")}`);
  if (!id.ok) {
    throw new Error("fixture device");
  }
  return id.value;
}

// Two clients of the example and one of the master's own, on another device.
function events(): readonly [JournalEvent, JournalEvent, JournalEvent] {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.client(3, "Свой");
  const [a, b, c] = j.events;
  if (a === undefined || b === undefined || c === undefined) {
    throw new Error("fixture");
  }
  return [a, b, c];
}

async function withBase(fn: (name: string) => Promise<void>): Promise<void> {
  const name = baseName();
  try {
    await fn(name);
  } finally {
    await deleteJournal(name);
  }
}

async function databases(): Promise<string[]> {
  return (await indexedDB.databases()).flatMap((d) => (d.name === undefined ? [] : [d.name]));
}

test("base: an empty start is empty, and nothing else is made", async () => {
  await withBase(async (name) => {
    const before = await databases();
    const base = await openBase(name, newDeviceId);
    assertEquals(base.isEmpty, true);
    assertEquals(await base.journal.store.all(), []);
    base.journal.close();
    assertEquals(
      (await databases()).filter((d) => !before.includes(d)),
      [name],
      "only the base itself",
    );
  });
});

test("base: «на примере» writes into the same base, and the next start has it", async () => {
  await withBase(async (name) => {
    const [a, b] = events();
    const base = await openBase(name, newDeviceId);
    await writeExample(base.journal.store, [a, b]);
    base.journal.close();
    const again = await openBase(name, newDeviceId);
    assertEquals(again.isEmpty, false);
    assertEquals(await again.journal.store.all(), [a, b]);
    assertEquals(again.journal.device, base.journal.device, "the same copy of the storage");
    again.journal.close();
  });
});

test("base: the master's own client goes next to the example's", async () => {
  await withBase(async (name) => {
    const [a, b, own] = events();
    const base = await openBase(name, newDeviceId);
    await writeExample(base.journal.store, [a, b]);
    const written = await base.journal.store.append([own]);
    assert(written.ok, "the own client is written");
    base.journal.close();
    const again = await openBase(name, newDeviceId);
    assertEquals(await again.journal.store.all(), [a, b, own]);
    again.journal.close();
  });
});

// The example numbers its events on a device of its own: the master's first
// client, numbered on the base's device, takes no number of the example's.
test("base: the master's first client after the real example is not refused", async () => {
  await withBase(async (name) => {
    const [first, ...rest] = demoJournal(ms(T0));
    assert(first !== undefined, "the demo journal is not empty");
    const base = await openBase(name, newDeviceId);
    await writeExample(base.journal.store, [first, ...rest]);
    const head = await base.journal.store.head(base.journal.device);
    const own: JournalEvent = {
      ...newEnvelope(head, ms(T0), {
        device: base.journal.device,
        newEventId: () => {
          const id = eventId(uuid(9001));
          assert(id.ok, "fixture event id");
          return id.value;
        },
      }),
      type: "client.created",
      data: { id: client(9001), alias: "Свой", notes: "" },
    };
    assertEquals(await base.journal.store.append([own]), { ok: true, value: undefined });
    base.journal.close();
  });
});

// A double tap on «Показать на примере»: both see an empty base, the second
// finds the seed written by the first, and that is no error.
test("base: two entries at once write the example once", async () => {
  await withBase(async (name) => {
    const [a, b] = events();
    const base = await openBase(name, newDeviceId);
    await Promise.all([
      writeExample(base.journal.store, [a, b]),
      writeExample(base.journal.store, [a, b]),
    ]);
    assertEquals(await base.journal.store.all(), [a, b]);
    base.journal.close();
  });
});

test("base: erasing deletes all of it; the next start is empty with a new device", async () => {
  await withBase(async (name) => {
    const [a, b, own] = events();
    const base = await openBase(name, newDeviceId);
    await writeExample(base.journal.store, [a, b]);
    await base.journal.store.append([own]);
    await eraseBase(name, base.journal);
    assertEquals((await databases()).includes(name), false, "the base is gone");
    const again = await openBase(name, newDeviceId);
    assertEquals(again.isEmpty, true);
    assertEquals(await again.journal.store.all(), []);
    assert(again.journal.device !== base.journal.device, "a new device");
    again.journal.close();
  });
});

// Another window that has the base open (a page without Web Locks, over plain
// HTTP) closes its connection when asked, so the delete is not blocked.
test("base: another open connection does not hold the erasing up", async () => {
  await withBase(async (name) => {
    const [a] = events();
    const base = await openBase(name, newDeviceId);
    await writeExample(base.journal.store, [a]);
    const other = await openJournal(name, { newDeviceId });
    assertEquals((await other.store.all()).length, 1, "the other window reads the base");
    await eraseBase(name, base.journal);
    assertEquals((await databases()).includes(name), false, "the base is gone");
    other.close();
  });
});

// That other window does not open the base again behind the erasing: it
// would make a new empty base under the clients it still shows. It is told
// the base is gone (the page reloads) and refuses what comes after.
test("base: a window whose base was erased elsewhere does not make a new one", async () => {
  await withBase(async (name) => {
    const [a] = events();
    const base = await openBase(name, newDeviceId);
    await writeExample(base.journal.store, [a]);
    let gone = 0;
    const other = await openBase(name, newDeviceId, () => {
      gone += 1;
    });
    await eraseBase(name, base.journal);
    assertEquals(gone, 1, "the other window is told");
    let refused = false;
    try {
      await other.journal.store.all();
    } catch {
      refused = true;
    }
    assert(refused, "the other window refuses to read");
    assertEquals((await databases()).includes(name), false, "no new base is made");
    other.journal.close();
  });
});
