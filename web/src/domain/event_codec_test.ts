// The codec of whole events: one full sample per kind, and every field of it
// missing, of a wrong type and out of range.
import { assert, assertEquals } from "../testing/assert.ts";
import { type DecodeError, parseJson } from "./codec.ts";
import { decodeEvent, type Path } from "./event_codec.ts";
import {
  block,
  client,
  day,
  device,
  journal,
  lesson,
  ms,
  must,
  part,
  payment,
  T0,
  uuid,
} from "./fixture_test.ts";
import { hlc } from "./hlc.brand.ts";
import { eventId } from "./ids.brand.ts";
import type { Envelope, JournalEvent, PaymentPart } from "./journal.ts";
import { type Money, money } from "./money.brand.ts";

const MAX = Number.MAX_SAFE_INTEGER;
// The limits at the boundary: a billion of the major
// unit, the parts of a split, the last moment a Date can hold.
const TOP_SUM = 100_000_000_000;
const TOP_LESSONS = 1000;
const TOP_MINUTES = 1440;
const TOP_TIME = 8_640_000_000_000_000;
const m = (minor: number): Money => must(money(minor));

const HEAD: Required<Envelope> = {
  id: must(eventId(uuid(9001))),
  dev: device("dev-a"),
  seq: 1,
  at: must(hlc(T0 * 1024)),
  actor: "master",
  src: "tap",
};

// Samples carry the optional fields too: a field added to an event kind does
// not compile until it is here, and then the round trip wants it decoded.
type Kind = JournalEvent["type"];
type DataOf<K extends Kind> = Required<Extract<JournalEvent, { readonly type: K }>["data"]>;

const PART: Required<PaymentPart> = part(1, 300_000, 2);

const DATA: { readonly [K in Kind]: DataOf<K> } = {
  "client.created": { id: client(1), alias: "Мощный лев 🦁", notes: 'ячейка 5\n\t«5» \\ "' },
  "client.changed": { client_id: client(1), status: "archived" },
  "block.created": {
    id: block(1),
    client_id: client(1),
    purchased: 5,
    price: m(750_000),
    purchased_on: day(T0),
    expires_on: day(T0),
  },
  "lesson.created": {
    id: lesson(1),
    client_id: client(1),
    starts_at: ms(T0),
    duration: 60,
    note: "зал",
  },
  "lesson.completed": { lesson_id: lesson(1), occurred_at: ms(T0) },
  "payment.recorded": {
    id: payment(1),
    client_id: client(1),
    parts: [PART, part(2, 100, 1)],
    paid_at: ms(T0),
    receipt_status: "pending",
    note: "перевод",
  },
  "payment.changed": { payment_id: payment(1), receipt_status: "issued", note: "чек" },
  "event.voided": { event_id: must(eventId(uuid(9002))), reason: "ошибка" },
};

const NULLABLE = ["data.expires_on", "data.parts.0.block_id", "data.parts.1.block_id"];
const OPTIONAL = ["payment.changed data.receipt_status", "payment.changed data.note"];

function sample(kind: string): unknown {
  return { ...HEAD, type: kind, data: Reflect.get(DATA, kind) };
}

// A copy of `node` with `value` put at the path; without it, the field is taken away.
function edited(node: unknown, path: Path, put: { readonly value: unknown } | null): unknown {
  const [key, ...rest] = path;
  if (key === undefined) {
    return put?.value;
  }
  if (Array.isArray(node)) {
    const items: readonly unknown[] = node;
    return items.map((x, i) => (i === key ? edited(x, rest, put) : x));
  }
  if (typeof node !== "object" || node === null) {
    throw new Error(`no ${String(key)} to edit`);
  }
  const fields: [string, unknown][] = Object.entries(node);
  const at = fields.findIndex(([name]) => name === key);
  if (rest.length === 0 && put === null) {
    fields.splice(at, 1);
  } else if (at === -1) {
    fields.push([String(key), edited(undefined, rest, put)]);
  } else {
    fields[at] = [String(key), edited(fields[at]?.[1], rest, put)];
  }
  return Object.fromEntries(fields);
}

type Node = { readonly path: Path; readonly value: unknown };

// Every field and every list item inside, the outer ones first.
function nodes(value: unknown, path: Path = []): readonly Node[] {
  if (typeof value !== "object" || value === null) {
    return [];
  }
  const entries: readonly [string, unknown][] = Object.entries(value);
  return entries.flatMap(([name, inner]) => {
    const here = [...path, Array.isArray(value) ? Number(name) : name];
    return [{ path: here, value: inner }, ...nodes(inner, here)];
  });
}

function fails(value: unknown, path: Path, error: DecodeError, message: string): void {
  assertEquals(decodeEvent(value), { ok: false, error: { path, error } }, message);
}

const KINDS = Object.keys(DATA);

Deno.test("decodeEvent: every kind goes through JSON and back", () => {
  for (const kind of KINDS) {
    const event = sample(kind);
    assertEquals(decodeEvent(event), { ok: true, value: event }, kind);
    const text = JSON.stringify(event);
    assertEquals(decodeEvent(must(parseJson(text))), { ok: true, value: event }, `${kind}: JSON`);
  }
});

Deno.test("decodeEvent: the fixture journal goes through JSON and back", () => {
  const j = journal();
  j.client(1, "Лев", { notes: "через Марину" });
  j.block(1, 1, 5, T0, { price: 750_000 });
  j.lesson(1, 1, T0);
  const mark = j.completed(1, { dev: "dev-b" });
  j.paid(1, 1, null, 1, { amount: 100 });
  j.paymentChanged(1, { note: "" });
  j.paymentChanged(1, { receipt_status: "none" });
  j.voided(mark);
  for (const e of j.events) {
    assertEquals(decodeEvent(must(parseJson(JSON.stringify(e)))), { ok: true, value: e }, e.type);
  }
});

Deno.test("decodeEvent: a missing field is named", () => {
  for (const kind of KINDS) {
    for (const { path } of nodes(sample(kind))) {
      const name = `${kind} ${path.join(".")}`;
      if (typeof path.at(-1) === "number") {
        continue;
      }
      const without = edited(sample(kind), path, null);
      if (OPTIONAL.includes(name)) {
        assertEquals(decodeEvent(without), { ok: true, value: without }, name);
      } else {
        fails(without, path, { kind: "missing" }, name);
      }
    }
  }
});

type TypeName = "string" | "number" | "array" | "object";

function typeOf(value: unknown): TypeName {
  if (typeof value === "string") {
    return "string";
  }
  if (typeof value === "number") {
    return "number";
  }
  return Array.isArray(value) ? "array" : "object";
}

Deno.test("decodeEvent: a field of a wrong type is named", () => {
  const wrong: readonly (readonly [TypeName | "none", unknown])[] = [
    ["none", undefined],
    ["none", null],
    ["none", true],
    ["none", () => 1],
    ["string", "1"],
    ["number", 1],
    ["array", []],
    ["object", {}],
  ];
  for (const kind of KINDS) {
    for (const { path, value } of nodes(sample(kind))) {
      const expected = typeOf(value);
      for (const [type, bad] of wrong) {
        if (type === expected || (bad === null && NULLABLE.includes(path.join(".")))) {
          continue;
        }
        const message = `${kind} ${path.join(".")} = ${String(bad)}`;
        fails(
          edited(sample(kind), path, { value: bad }),
          path,
          { kind: "type", expected },
          message,
        );
      }
    }
  }
});

Deno.test("decodeEvent: only plain objects count", () => {
  const object: DecodeError = { kind: "type", expected: "object" };
  for (const bad of [undefined, null, "{}", 1, [], new Map(), new Date(T0)]) {
    fails(bad, [], object, String(bad));
  }
  const event = sample("client.created");
  // Fields of a prototype are not the event's own.
  fails(Object.create(Object(event)), [], object, "inherited event");
  const data: unknown = Object.create(DATA["client.created"]);
  fails(edited(event, ["data"], { value: data }), ["data"], object, "inherited data");
  const bare: unknown = Object.assign(Object.create(null), event);
  assertEquals(decodeEvent(bare), { ok: true, value: event }, "no prototype");
});

Deno.test("decodeEvent: an unknown field is refused in every object", () => {
  for (const kind of KINDS) {
    const objects = nodes(sample(kind)).filter((n) => typeOf(n.value) === "object");
    for (const path of [[], ...objects.map((n) => n.path)]) {
      for (const name of ["extra", "__proto__", "toString"]) {
        const at = [...path, name];
        const message = `${kind} ${at.join(".")}`;
        fails(edited(sample(kind), at, { value: 1 }), at, { kind: "unknown_field" }, message);
      }
    }
  }
  // The parts of a payment never change by an edit.
  const parts = edited(sample("payment.changed"), ["data", "parts"], { value: [PART] });
  fails(parts, ["data", "parts"], { kind: "unknown_field" }, "parts of a change");
});

Deno.test("decodeEvent: an unknown field is told before any other failure of the object", () => {
  // Whoever wrote a field unknown here may have changed the others with it.
  const newer = { payment_id: uuid(3001), amount: 1 };
  fails(
    edited(sample("payment.changed"), ["data"], { value: newer }),
    ["data", "amount"],
    { kind: "unknown_field" },
    "no known field changed",
  );
  fails(
    edited(sample("client.created"), ["data"], { value: { id: 1, name: "Лев" } }),
    ["data", "name"],
    { kind: "unknown_field" },
    "a bad field and a missing one",
  );
  fails(
    { ...HEAD, type: "client.created", data: null, extra: 1 },
    ["extra"],
    { kind: "unknown_field" },
    "bad data",
  );
});

Deno.test("decodeEvent: an unknown kind is an error of its own", () => {
  for (const type of ["lesson.no_show", "Client.created", "", "toString", "__proto__"]) {
    // Told before the other fields, which the kind may have changed.
    const newer = { type, data: 1, extra: 1 };
    fails(newer, ["type"], { kind: "unknown_type" }, type);
  }
});

const ID: DecodeError = { kind: "id", error: { kind: "format" } };
const NIL: DecodeError = { kind: "id", error: { kind: "nil" } };
const NIL_ID = "00000000-0000-0000-0000-000000000000";
const INTEGER: DecodeError = { kind: "integer" };
const RANGE: DecodeError = { kind: "range" };
const DATE: DecodeError = { kind: "date", error: { kind: "day" } };
const CHOICE: DecodeError = { kind: "choice" };
const text = (kind: "empty" | "newline" | "control" | "too_long", at: number): DecodeError => ({
  kind: "text",
  error: { kind, at },
});

type Bad = readonly [value: unknown, error: DecodeError];
const BAD_ID: readonly Bad[] = [
  [uuid(1).toUpperCase().replaceAll("0", "A"), ID],
  [NIL_ID, NIL],
];
const NOT_INTEGER: readonly Bad[] = [0.5, Number.NaN, 2 ** 53, -0].map((n) => [n, INTEGER]);
const from = (min: number, max?: number): readonly Bad[] => [
  ...NOT_INTEGER,
  [min - 1, RANGE],
  ...(max === undefined ? [] : [[max + 1, RANGE] as const]),
];
const BAD_TIME = from(-TOP_TIME, TOP_TIME);
const BAD_NOTE: readonly Bad[] = [
  ["a\r\nb", text("control", 1)],
  ["а".repeat(2001), text("too_long", 2000)],
];

// The values out of range per field: of the envelope, then per kind.
const BAD_HEAD: Readonly<Record<string, readonly Bad[]>> = {
  id: BAD_ID,
  dev: BAD_ID,
  seq: from(1),
  at: [...NOT_INTEGER, [-1, INTEGER]],
  actor: [["Master", CHOICE]],
  src: [["manual-fix", CHOICE]],
};
const BAD_PART: Readonly<Record<string, readonly Bad[]>> = {
  block_id: BAD_ID,
  amount: from(0, TOP_SUM),
  lessons_count: from(0, TOP_LESSONS),
};
const BAD_DATA: { readonly [K in Kind]: Readonly<Record<string, readonly Bad[]>> } = {
  "client.created": {
    id: BAD_ID,
    alias: [
      ["", text("empty", 0)],
      ["а\nб", text("newline", 1)],
      ["а".repeat(65), text("too_long", 64)],
    ],
    notes: BAD_NOTE,
  },
  "client.changed": { client_id: BAD_ID, status: [["Archived", CHOICE]] },
  "block.created": {
    id: BAD_ID,
    client_id: BAD_ID,
    purchased: from(1, TOP_LESSONS),
    price: from(0, TOP_SUM),
    purchased_on: [["2026-02-29", DATE]],
    expires_on: [["2026-02-29", DATE]],
  },
  "lesson.created": {
    id: BAD_ID,
    client_id: BAD_ID,
    starts_at: BAD_TIME,
    duration: from(1, TOP_MINUTES),
    note: BAD_NOTE,
  },
  "lesson.completed": { lesson_id: BAD_ID, occurred_at: BAD_TIME },
  "payment.recorded": {
    id: BAD_ID,
    client_id: BAD_ID,
    "parts.0.block_id": BAD_PART["block_id"] ?? [],
    "parts.0.amount": BAD_PART["amount"] ?? [],
    "parts.0.lessons_count": BAD_PART["lessons_count"] ?? [],
    "parts.1.block_id": BAD_PART["block_id"] ?? [],
    "parts.1.amount": BAD_PART["amount"] ?? [],
    "parts.1.lessons_count": BAD_PART["lessons_count"] ?? [],
    paid_at: BAD_TIME,
    receipt_status: [["given", CHOICE]],
    note: BAD_NOTE,
  },
  "payment.changed": {
    payment_id: BAD_ID,
    receipt_status: [["given", CHOICE]],
    note: BAD_NOTE,
  },
  "event.voided": { event_id: BAD_ID, reason: BAD_NOTE },
};

Deno.test("decodeEvent: a field out of range is named, every field", () => {
  for (const kind of KINDS) {
    const ofData: unknown = Reflect.get(BAD_DATA, kind);
    for (const { path, value } of nodes(sample(kind))) {
      const name = path.join(".");
      if (typeof value === "object" || name === "type") {
        continue;
      }
      const table = path[0] === "data" ? ofData : BAD_HEAD;
      const key = path[0] === "data" ? path.slice(1).join(".") : name;
      const bad: unknown = Reflect.get(Object(table), key);
      assert(Array.isArray(bad) && bad.length > 0, `${kind} ${name} has no bad values`);
      const pairs: readonly Bad[] = bad;
      for (const [wrong, error] of pairs) {
        const message = `${kind} ${name} = ${String(wrong)}`;
        fails(edited(sample(kind), path, { value: wrong }), path, error, message);
      }
    }
  }
});

Deno.test("decodeEvent: the edges of the ranges are good", () => {
  const good: readonly (readonly [Kind, string, unknown])[] = [
    ["client.created", "seq", MAX],
    ["client.created", "at", 0],
    ["client.created", "data.alias", "а".repeat(64)],
    ["client.created", "data.notes", ""],
    ["block.created", "data.purchased", 1],
    ["block.created", "data.purchased", TOP_LESSONS],
    ["block.created", "data.price", 0],
    ["block.created", "data.price", TOP_SUM],
    ["block.created", "data.expires_on", null],
    ["lesson.created", "data.duration", 1],
    ["lesson.created", "data.duration", TOP_MINUTES],
    ["lesson.created", "data.starts_at", -TOP_TIME],
    ["lesson.created", "data.starts_at", TOP_TIME],
    ["lesson.completed", "data.occurred_at", TOP_TIME],
    ["payment.recorded", "data.paid_at", TOP_TIME],
    ["payment.recorded", "data.parts.0.lessons_count", TOP_LESSONS],
    ["lesson.created", "data.note", ""],
    ["payment.recorded", "data.note", "а".repeat(2000)],
    ["payment.recorded", "data.parts", [{ block_id: null, amount: 0, lessons_count: 0 }]],
    ["payment.changed", "data.note", ""],
    ["event.voided", "data.reason", ""],
  ];
  for (const [kind, path, value] of good) {
    const steps = path.split(".").map((step) => (step === "0" ? 0 : step));
    const event = edited(sample(kind), steps, { value });
    assertEquals(decodeEvent(event), { ok: true, value: event }, `${kind} ${path}`);
  }
});

Deno.test("decodeEvent: a payment has a part, and the parts add up to a sum", () => {
  const parts = ["data", "parts"];
  const pay = (value: unknown) => edited(sample("payment.recorded"), parts, { value });
  fails(pay([]), parts, { kind: "empty" }, "no parts");
  const whole = pay([part(1, TOP_SUM - 1, 1), part(2, 1, 1)]);
  assertEquals(decodeEvent(whole), { ok: true, value: whole }, "the largest sum");
  fails(pay([part(1, TOP_SUM, 1), part(2, 1, 1)]), parts, RANGE, "past the largest sum");
});

Deno.test("decodeEvent: two parts of one payment may name one block", () => {
  const twice = edited(sample("payment.recorded"), ["data", "parts"], {
    value: [part(1, 100, 1), part(1, 200, 2)],
  });
  assertEquals(decodeEvent(twice), { ok: true, value: twice });
});

Deno.test("decodeEvent: a change of a payment changes something", () => {
  const data = { value: { payment_id: uuid(3001) } };
  fails(edited(sample("payment.changed"), ["data"], data), ["data"], { kind: "empty" }, "nothing");
});
