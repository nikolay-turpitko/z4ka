// Booking: the lesson form's default start, clashes and recent clients.
import { assertEquals } from "../testing/assert.ts";
import { type Busy, busyLessons, clientsByRecency, nextFreeSlot, overlaps } from "./booking.ts";
import { client, DAY, journal, ms, T0 } from "./fixture_test.ts";
import { type ClientState, fold, type State } from "./fold.ts";

// A moment on 2026-12-15 UTC.
const at = (h: number, m: number, s = 0, milli = 0): number =>
  Date.UTC(2026, 11, 15, h, m, s, milli);

const busy = (start: number, duration: number): Busy => ({ startsAt: ms(start), duration });

const aliases = (clients: readonly ClientState[]): readonly string[] => clients.map((c) => c.alias);

Deno.test("nextFreeSlot on an empty day is the next half hour", () => {
  assertEquals(nextFreeSlot([], ms(at(10, 7, 30)), 60), { ok: true, value: at(10, 30) });
});

Deno.test("nextFreeSlot: the half hour strictly after now", () => {
  assertEquals(nextFreeSlot([], ms(at(10, 30)), 60), { ok: true, value: at(11, 0) });
  assertEquals(nextFreeSlot([], ms(at(10, 29, 59, 999)), 60), { ok: true, value: at(10, 30) });
  assertEquals(nextFreeSlot([], ms(at(23, 45)), 30), {
    ok: true,
    value: Date.UTC(2026, 11, 16),
  });
});

Deno.test("nextFreeSlot: a clash moves to the next half hour", () => {
  const ten = busy(at(10, 30), 60);
  assertEquals(nextFreeSlot([ten], ms(at(10, 7)), 60), { ok: true, value: at(11, 30) });
  const quarter = busy(at(10, 45), 30);
  assertEquals(nextFreeSlot([quarter], ms(at(10, 7)), 60), { ok: true, value: at(11, 30) });
});

Deno.test("nextFreeSlot: touching ends leave the half hour free", () => {
  const eleven = busy(at(11, 30), 60);
  assertEquals(nextFreeSlot([eleven], ms(at(10, 7)), 60), { ok: true, value: at(10, 30) });
});

Deno.test("nextFreeSlot: back-to-back lessons are both busy", () => {
  const lessons = [busy(at(10, 30), 60), busy(at(11, 30), 60)];
  assertEquals(nextFreeSlot(lessons, ms(at(10, 7)), 30), { ok: true, value: at(12, 30) });
});

Deno.test("nextFreeSlot: the very next half hour is tried", () => {
  assertEquals(nextFreeSlot([busy(at(10, 30), 30)], ms(at(10, 7)), 30), {
    ok: true,
    value: at(11, 0),
  });
});

Deno.test("nextFreeSlot: a one-shot iterable is enough for every candidate", () => {
  const lessons = [busy(at(11, 0), 30), busy(at(10, 30), 30)].values();
  assertEquals(nextFreeSlot(lessons, ms(at(10, 7)), 30), { ok: true, value: at(11, 30) });
});

Deno.test("nextFreeSlot: a bad duration is an error", () => {
  for (const duration of [0, -30, 1.5]) {
    assertEquals(nextFreeSlot([], ms(at(10, 7)), duration), {
      ok: false,
      error: { kind: "duration" },
    });
  }
});

Deno.test("overlaps: touching ends are not an overlap", () => {
  assertEquals(overlaps([busy(at(10, 0), 30)], ms(at(10, 30)), 60), false);
  assertEquals(overlaps([busy(at(11, 30), 30)], ms(at(10, 30)), 60), false);
});

Deno.test("overlaps: inside and covering are overlaps", () => {
  assertEquals(overlaps([busy(at(10, 45), 15)], ms(at(10, 30)), 60), true);
  assertEquals(overlaps([busy(at(10, 0), 120)], ms(at(10, 30)), 60), true);
});

Deno.test("clientsByRecency: by the last event, the most recent first", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.client(3, "Тихий кот");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 5);
  j.lesson(1, 2, T0 + DAY);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(aliases(clientsByRecency(s)), ["Мощный лев", "Лань", "Тихий кот"]);
});

Deno.test("clientsByRecency: eventOrder decides, not the order of the array", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.block(1, 1, 5, T0);
  assertEquals(aliases(clientsByRecency(fold(j.events.toReversed()))), ["Лань", "Мощный лев"]);
});

Deno.test("clientsByRecency: at the same moment the later number of the device wins", () => {
  const j = journal();
  j.client(1, "Лань", { at: T0 });
  j.client(2, "Мощный лев", { at: T0 });
  j.block(1, 1, 5, T0, { at: T0 });
  assertEquals(aliases(clientsByRecency(fold(j.events))), ["Лань", "Мощный лев"]);
});

Deno.test("clientsByRecency: a completion dates the client", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.lesson(1, 2, T0 + DAY);
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 5);
  j.completed(1);
  const s = fold(j.events);
  assertEquals(aliases(clientsByRecency(s)), ["Мощный лев", "Лань"]);
});

Deno.test("clientsByRecency: a client whose creation was voided is left out", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  const third = j.client(3, "Тихий кот");
  j.block(1, 1, 5, T0);
  j.paid(1, 1, 1, 5);
  j.lesson(1, 2, T0 + DAY);
  j.completed(1);
  j.voided(third);
  const s = fold(j.events);
  assertEquals(aliases(clientsByRecency(s)), ["Мощный лев", "Лань"]);
});

Deno.test("clientsByRecency: a void does not raise the client of its target", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.client(3, "Тихий кот");
  const third = j.block(1, 3, 5, T0);
  j.block(2, 1, 5, T0);
  j.paid(1, 1, 2, 5);
  j.lesson(1, 2, T0 + DAY);
  j.completed(1);
  j.voided(third);
  const s = fold(j.events);
  assertEquals(aliases(clientsByRecency(s)), ["Мощный лев", "Лань", "Тихий кот"]);
});

Deno.test("clientsByRecency: a voided payment still counts", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.client(3, "Тихий кот");
  j.block(1, 1, 5, T0);
  const payment = j.paid(1, 1, 1, 5);
  j.lesson(1, 2, T0 + DAY);
  j.completed(1);
  j.voided(payment);
  const s = fold(j.events);
  assertEquals(aliases(clientsByRecency(s)), ["Мощный лев", "Лань", "Тихий кот"]);
});

Deno.test("clientsByRecency: a completion of a voided lesson still dates its client", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  const lesson = j.lesson(1, 1, T0 + DAY);
  j.completed(1);
  j.voided(lesson);
  j.block(1, 2, 5, T0);
  // The void itself does not count: Лань's last event is the completion.
  assertEquals(aliases(clientsByRecency(fold(j.events))), ["Мощный лев", "Лань"]);
  j.completed(1);
  assertEquals(aliases(clientsByRecency(fold(j.events))), ["Лань", "Мощный лев"]);
});

Deno.test("clientsByRecency: a payment change dates the client of the payment", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Мощный лев");
  j.paid(1, 1, null, 1);
  j.paid(2, 2, null, 1);
  j.paymentChanged(1, { receipt_status: "issued" });
  // A payment the state does not know names no client.
  j.paymentChanged(3, { receipt_status: "issued" });
  assertEquals(aliases(clientsByRecency(fold(j.events))), ["Лань", "Мощный лев"]);
});

Deno.test("clientsByRecency: a client without events goes last, by id", () => {
  const s: State = {
    clients: new Map([
      [client(2), { id: client(2), alias: "Мощный лев", notes: "", status: "active" }],
      [client(1), { id: client(1), alias: "Лань", notes: "", status: "active" }],
    ]),
    blocks: new Map(),
    lessons: new Map(),
    payments: new Map(),
    recent: new Map(),
  };
  assertEquals(aliases(clientsByRecency(s)), ["Лань", "Мощный лев"]);
});

Deno.test("clientsByRecency: a client in the archive is not offered", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.clientChanged(1, "archived");
  assertEquals(aliases(clientsByRecency(fold(j.events))), ["Лев"]);
  j.clientChanged(1, "active");
  assertEquals(aliases(clientsByRecency(fold(j.events))), ["Лань", "Лев"]);
});

Deno.test("busyLessons: lessons to come of a client in the archive leave their time free", () => {
  const j = journal();
  j.client(1, "Лань");
  j.client(2, "Лев");
  j.lesson(1, 1, T0 + DAY);
  j.lesson(2, 2, T0 + 2 * DAY);
  j.lesson(3, 1, T0 - DAY);
  j.clientChanged(1, "archived");
  assertEquals(
    busyLessons(fold(j.events), ms(T0)).map((l) => l.startsAt),
    [ms(T0 + 2 * DAY), ms(T0 - DAY)],
  );
});
