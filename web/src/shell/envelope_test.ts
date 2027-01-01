// The envelope of a new event: its own sequence number and the hybrid clock
// from the journal, not from the phone's clock.
import { device, HOUR, journal, MINUTE, must, T0, uuid } from "../domain/fixture_test.ts";
import { eventId } from "../domain/ids.brand.ts";
import type { JournalEvent } from "../domain/journal.ts";
import { type Time, time } from "../domain/time.brand.ts";
import { assertEquals, assertThrows } from "../testing/assert.ts";
import { newEnvelope, newEnvelopes } from "./envelope.ts";
import { type Head, headOf } from "./store.ts";

function moment(ms: number): Time {
  const r = time(ms);
  if (!r.ok) {
    throw new Error(`time(${ms}) rejected`);
  }
  return r.value;
}

const T = T0;

const ID = must(eventId("00000000-0000-4000-8000-000000000500"));
const DEPS = { device: device("dev-a"), newEventId: () => ID };

function head(events: readonly JournalEvent[]): Head {
  return headOf(events, DEPS.device);
}

Deno.test("newEnvelope on an empty journal", () => {
  assertEquals(newEnvelope(head([]), moment(T), DEPS), {
    id: ID,
    dev: device("dev-a"),
    seq: 1,
    at: T * 1024,
    actor: "master",
    src: "tap",
  });
});

function ownAndForeign(): readonly JournalEvent[] {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.client(3, "Каа");
  j.client(4, "Сова", { dev: "dev-b" });
  const [a, b, c, foreign] = j.events;
  if (a === undefined || b === undefined || c === undefined || foreign === undefined) {
    throw new Error("fixture");
  }
  return [a, b, c, { ...foreign, seq: 9 }];
}

Deno.test("newEnvelope numbers the events of its own device only", () => {
  assertEquals(newEnvelope(head(ownAndForeign()), moment(T), DEPS).seq, 4);
});

Deno.test("newEnvelope takes the largest number, whatever the order of the array", () => {
  assertEquals(newEnvelope(head(ownAndForeign().toReversed()), moment(T), DEPS).seq, 4);
});

Deno.test("newEnvelope never goes back behind the journal's largest moment", () => {
  const j = journal();
  j.client(1, "Лань", { dev: "dev-b", at: T + HOUR });
  const [remote] = j.events;
  if (remote === undefined) {
    throw new Error("fixture");
  }
  assertEquals(newEnvelope(head([remote]), moment(T), DEPS).at, (T + HOUR) * 1024 + 1);
});

Deno.test("newEnvelope takes the wall clock when it is ahead of the journal", () => {
  const j = journal();
  j.client(1, "Лань", { at: T + MINUTE });
  assertEquals(newEnvelope(head(j.events), moment(T + HOUR), DEPS).at, (T + HOUR) * 1024);
});

Deno.test("newEnvelope refuses a moment the clock cannot hold", () => {
  assertThrows(() => newEnvelope(head([]), moment(8_796_093_022_208), DEPS));
});

Deno.test("newEnvelopes refuses a number past the safe integers", () => {
  const max = Number.MAX_SAFE_INTEGER;
  const [first] = ownAndForeign();
  if (first === undefined) {
    throw new Error("fixture");
  }
  assertThrows(() => newEnvelope(head([{ ...first, seq: max }]), moment(T), DEPS));
  // The last number is still given, the one after it in the batch is not.
  const next = newEnvelopes(head([{ ...first, seq: max - 1 }]), moment(T), DEPS);
  assertEquals(next().seq, max);
  assertThrows(next);
});

Deno.test("newEnvelopes: the number and the clock grow inside one batch", () => {
  const ids = [501, 502, 503].map((n) => must(eventId(uuid(n))));
  let n = 0;
  const newEventId = () => must(eventId(uuid(501 + n++)));
  const next = newEnvelopes(head(ownAndForeign()), moment(T + HOUR), { ...DEPS, newEventId });
  const batch = [next(), next(), next()];
  assertEquals(
    batch.map((e) => [e.id, e.seq, e.at]),
    [
      [ids[0], 4, (T + HOUR) * 1024],
      [ids[1], 5, (T + HOUR) * 1024 + 1],
      [ids[2], 6, (T + HOUR) * 1024 + 2],
    ],
  );
});

Deno.test("newEnvelopes: behind a fast clock the batch still follows the journal", () => {
  const j = journal();
  j.client(1, "Лань", { dev: "dev-b", at: T + HOUR });
  const next = newEnvelopes(head(j.events), moment(T), DEPS);
  assertEquals([next().at, next().at], [(T + HOUR) * 1024 + 1, (T + HOUR) * 1024 + 2]);
});
