// The state by client is the fold of the whole journal: the parts folded
// apart and put together give the same entries in the same order.
import { assertEquals } from "../testing/assert.ts";
import { client, DAY, journal, lesson, payment, T0 } from "./fixture_test.ts";
import { fold } from "./fold.ts";
import { clientPart, mergeParts, partsOf } from "./parts.ts";
import { listed, randomJournal } from "./random_journal_test.ts";

Deno.test("parts: put together they are the fold of the whole journal", () => {
  for (let seed = 1; seed <= 300; seed += 1) {
    const events = randomJournal(seed, 20 + (seed % 7) * 20);
    assertEquals(
      listed(mergeParts(partsOf(events).parts.values())),
      listed(fold(events)),
      `seed ${seed}`,
    );
  }
});

Deno.test("parts: a client's part holds only its own entries", () => {
  for (let seed = 1; seed <= 100; seed += 1) {
    for (const [c, part] of partsOf(randomJournal(seed, 120)).parts) {
      assertEquals(part.client, c);
      for (const list of [part.blocks, part.lessons, part.payments]) {
        assertEquals(
          list.filter((p) => p.v.client !== c),
          [],
          `seed ${seed}`,
        );
      }
      assertEquals(
        part.clients.filter((p) => p.v.id !== c),
        [],
        `seed ${seed}`,
      );
    }
  }
});

Deno.test("parts: an event naming what is not in the journal has no owner", () => {
  const j = journal();
  const created = j.client(1, "Лань");
  const completion = j.completed(5);
  const change = j.paymentChanged(6, { receipt_status: "issued" });
  const voidOfCompletion = j.voided(completion);
  const { owners, parts } = partsOf(j.events);
  assertEquals(owners.get(created), client(1));
  assertEquals(
    [owners.get(completion), owners.get(change), owners.get(voidOfCompletion)],
    [null, null, null],
  );
  assertEquals([...parts.keys()], [client(1)]);
});

Deno.test("parts: a void and a payment change belong to the client of their target", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  const paid = j.paid(1, 2, null, 1);
  const change = j.paymentChanged(1, { receipt_status: "issued" });
  const v = j.voided(paid);
  const vv = j.voided(v);
  const { owners } = partsOf(j.events);
  assertEquals(
    [owners.get(change), owners.get(v), owners.get(vv)],
    [client(2), client(2), client(2)],
  );
  assertEquals(fold(j.events).payments.get(payment(1))?.receiptStatus, "issued");
});

Deno.test("parts: one lesson id created for two clients (forged) — the first creation decides", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.lesson(1, 1, T0 + DAY);
  // The same id for another client, later: only a forged event does this.
  j.lesson(1, 2, T0 + 2 * DAY);
  const completion = j.completed(1);
  const { owners, parts } = partsOf(j.events);
  assertEquals(owners.get(completion), client(1));
  assertEquals(listed(mergeParts(parts.values())), listed(fold(j.events)));
  assertEquals(fold(j.events).lessons.get(lesson(1))?.client, client(1));
});

Deno.test("clientPart: entries of another client in the events are left out", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.block(1, 2, 5, T0);
  j.lesson(1, 2, T0 + DAY);
  j.paid(1, 2, 1, 1);
  const part = clientPart(client(1), j.events);
  assertEquals(
    [part.clients.length, part.blocks.length, part.lessons.length, part.payments.length],
    [1, 0, 0, 0],
  );
  assertEquals(part.recent, fold(j.events).recent.get(client(1)) ?? null);
});
