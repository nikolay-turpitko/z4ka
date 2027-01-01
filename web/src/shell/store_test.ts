// The journal port and its in-memory implementation: events are only
// appended, each id once (a repeated event is no duplicate).
import { device, HOUR, journal, T0 } from "../domain/fixture_test.ts";
import { fold } from "../domain/fold.ts";
import { listed, randomBatches, randomJournal } from "../domain/random_journal_test.ts";
import { assertEquals } from "../testing/assert.ts";
import { memoryStore } from "./store.ts";

function three() {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.client(3, "Каа");
  const [a, b, c] = j.events;
  if (a === undefined || b === undefined || c === undefined) {
    throw new Error("fixture");
  }
  return [a, b, c] as const;
}

Deno.test("memoryStore: reads back the seed and the appended events in order", async () => {
  const [a, b, c] = three();
  const store = memoryStore([a, b]);
  assertEquals(await store.append([c]), { ok: true, value: undefined });
  assertEquals(
    (await store.all()).map((e) => e.id),
    [a.id, b.id, c.id],
  );
});

Deno.test("memoryStore: an event with a known id is refused and not stored", async () => {
  const j = journal();
  j.client(1, "Лань");
  const [a] = j.events;
  if (a === undefined) {
    throw new Error("fixture");
  }
  const store = memoryStore([a]);
  assertEquals(await store.append([{ ...a, seq: 7 }]), {
    ok: false,
    error: { kind: "duplicate", id: a.id },
  });
  assertEquals((await store.all()).length, 1);
});

Deno.test("memoryStore: several events are written in their order, all at once", async () => {
  const [a, b, c] = three();
  const store = memoryStore([a]);
  assertEquals(await store.append([c, b]), { ok: true, value: undefined });
  assertEquals(
    (await store.all()).map((e) => e.id),
    [a.id, c.id, b.id],
  );
});

Deno.test("memoryStore: one known id refuses the whole batch", async () => {
  const [a, b, c] = three();
  const store = memoryStore([a]);
  const refused = { ok: false, error: { kind: "duplicate", id: a.id } };
  assertEquals(await store.append([b, a, c]), refused);
  assertEquals(await store.append([b, c, a]), refused);
  assertEquals(await store.all(), [a]);
  // Nothing of the refused batch is remembered as written.
  assertEquals((await store.append([b, c])).ok, true);
});

Deno.test("memoryStore: an id repeated inside the batch refuses the whole batch", async () => {
  const [a, b, c] = three();
  const store = memoryStore([a]);
  assertEquals(await store.append([b, c, { ...b, seq: 9 }]), {
    ok: false,
    error: { kind: "duplicate", id: b.id },
  });
  assertEquals(await store.all(), [a]);
});

Deno.test("memoryStore: a read is a snapshot, later appends do not change it", async () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  const [a, b] = j.events;
  if (a === undefined || b === undefined) {
    throw new Error("fixture");
  }
  const store = memoryStore([a]);
  const before = await store.all();
  await store.append([b]);
  assertEquals(before.length, 1);
});

Deno.test("memoryStore: a seed with a repeated id is a program error", () => {
  const j = journal();
  j.client(1, "Лань");
  const [a] = j.events;
  if (a === undefined) {
    throw new Error("fixture");
  }
  let thrown = "";
  try {
    memoryStore([a, a]);
  } catch (e) {
    thrown = e instanceof Error ? e.message : String(e);
  }
  assertEquals(thrown.includes(a.id), true, thrown);
});

// The number of an event on its device is its own too (a
// repeated (dev, seq) is refused by the storage).
Deno.test("memoryStore: a new id with a taken (dev, seq) refuses the whole batch", async () => {
  const [a, b, c] = three();
  const store = memoryStore([a]);
  const clash = { ...c, seq: a.seq };
  assertEquals(await store.append([b, clash]), {
    ok: false,
    error: { kind: "seq", id: clash.id },
  });
  assertEquals(await store.all(), [a]);
});

Deno.test("memoryStore: a (dev, seq) repeated inside the batch refuses the whole batch", async () => {
  const [a, b, c] = three();
  const store = memoryStore([a]);
  const clash = { ...c, seq: b.seq };
  assertEquals(await store.append([b, clash]), {
    ok: false,
    error: { kind: "seq", id: clash.id },
  });
  assertEquals(await store.all(), [a]);
});

Deno.test("memoryStore: the same seq on another device is no clash", async () => {
  const [a, b] = three();
  const store = memoryStore([a]);
  const other = { ...b, dev: device("dev-b"), seq: a.seq };
  assertEquals(await store.append([other]), { ok: true, value: undefined });
});

Deno.test("memoryStore: an event the codec refuses is a program error and nothing is written", async () => {
  const [a, b] = three();
  const store = memoryStore();
  const bad = { ...b, data: { ...b.data, alias: "" } } as typeof b;
  let thrown = "";
  try {
    await store.append([a, bad]);
  } catch (e) {
    thrown = e instanceof Error ? e.message : String(e);
  }
  assertEquals(thrown.includes("data.alias"), true, thrown);
  assertEquals(await store.all(), []);
});

Deno.test("memoryStore: the state kept batch by batch is the fold of the journal", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const events = randomJournal(seed, 30 + (seed % 5) * 30);
    const store = memoryStore();
    for (const batch of randomBatches(events, seed * 7)) {
      const [first, ...rest] = batch;
      if (first !== undefined) {
        const written = await store.append([first, ...rest]);
        assertEquals(written.ok, true, `seed ${seed}`);
      }
    }
    assertEquals(listed(await store.state()), listed(fold(events)), `seed ${seed}`);
  }
});

Deno.test("memoryStore: the head is the largest moment and one past the device's number", async () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 + HOUR });
  j.client(2, "Лев", { dev: "dev-b", at: T0 + 2 * HOUR });
  j.client(3, "Каа", { at: T0 });
  const store = memoryStore(j.events);
  assertEquals(await store.head(device("dev-a")), { last: (T0 + 2 * HOUR) * 1024, seq: 4 });
  assertEquals(await memoryStore().head(device("dev-a")), { last: null, seq: 1 });
});
