// The codec of whole events: what comes from storage, a file or an exchange is
// an event of a known kind, whole and in range, or an explicit error with the
// path of the bad field. Nothing is repaired and nothing is dropped: an unknown
// kind or field, written by a newer version, is refused, not lost silently.
//
// There is no encoder: an event is plain data, and JSON.stringify keeps it
// whole. What JSON would change (-0, a lone surrogate) is refused here.
import { MAX_DURATION } from "./booking.ts";
import {
  type DecodeError,
  readActor,
  readAlias,
  readClientStatus,
  readDate,
  readEventType,
  readHlc,
  readId,
  readIntegerFrom,
  readNotes,
  readReceiptStatus,
  readSource,
  readSum,
  readTime,
} from "./codec.ts";
import { blockId, clientId, deviceId, eventId, lessonId, paymentId } from "./ids.brand.ts";
import type {
  BlockCreated,
  ClientChanged,
  ClientCreated,
  Envelope,
  EventVoided,
  JournalEvent,
  LessonCompleted,
  LessonCreated,
  NonEmpty,
  PaymentChanged,
  PaymentPart,
  PaymentRecorded,
} from "./journal.ts";
import { addMoney, MAX_PARTS, MAX_SUM, ZERO_MONEY } from "./money.brand.ts";
import { err, ok, type Result } from "./result.ts";

// From the event down to the bad field: ["data", "parts", 0, "amount"].
export type Path = readonly (string | number)[];

export type EventError = { readonly path: Path; readonly error: DecodeError };

// Reads one value; the nested reader tells where inside it the failure is.
type Reader<T> = (value: unknown) => Result<T, DecodeError>;
type NestedReader<T> = (value: unknown) => Result<T, EventError>;

// The fields of one object. Every field the object may have is asked for here,
// whatever the others gave: what was not asked for is unknown.
type Fields = {
  readonly required: <T>(name: string, read: Reader<T>) => Result<T, EventError>;
  readonly optional: <T>(name: string, read: Reader<T>) => Result<T | undefined, EventError>;
  readonly nested: <T>(name: string, read: NestedReader<T>) => Result<T, EventError>;
};

function fail(error: DecodeError, ...path: Path): Result<never, EventError> {
  return err({ path, error });
}

function within<T>(step: string | number, r: Result<T, EventError>): Result<T, EventError> {
  return r.ok ? r : fail(r.error.error, step, ...r.error.path);
}

function isPlainObject(value: unknown): value is object {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

// Reads a plain object by its own fields. `build` asks for the fields and makes
// the value of them, or gives null when one of them failed. An unknown field is
// told first: whoever wrote it may have changed the others with it.
function readObject<T>(
  value: unknown,
  build: (fields: Fields) => Result<T, EventError> | null,
): Result<T, EventError> {
  if (!isPlainObject(value)) {
    return fail({ kind: "type", expected: "object" });
  }
  const left = new Map<string, unknown>(Object.entries(value));
  const failures: Result<never, EventError>[] = [];
  function nested<F>(name: string, read: NestedReader<F>): Result<F, EventError> {
    const field = left.has(name)
      ? within(name, read(left.get(name)))
      : fail({ kind: "missing" }, name);
    left.delete(name);
    if (!field.ok) {
      failures.push(field);
    }
    return field;
  }
  function required<F>(name: string, read: Reader<F>): Result<F, EventError> {
    return nested(name, (v) => {
      const r = read(v);
      return r.ok ? r : fail(r.error);
    });
  }
  const built = build({
    nested,
    required,
    optional: (name, read) => (left.has(name) ? required(name, read) : ok(undefined)),
  });
  const [unknown] = left.keys();
  if (unknown !== undefined) {
    return fail({ kind: "unknown_field" }, unknown);
  }
  const failed = failures[0] ?? built;
  if (failed === null) {
    throw new Error("readObject: no field failed, and nothing was built");
  }
  return failed;
}

function readClientCreated(value: unknown): Result<ClientCreated["data"], EventError> {
  return readObject(value, (f) => {
    const id = f.required("id", (v) => readId(v, clientId));
    const alias = f.required("alias", readAlias);
    const notes = f.required("notes", readNotes);
    return id.ok && alias.ok && notes.ok
      ? ok({ id: id.value, alias: alias.value, notes: notes.value })
      : null;
  });
}

function readClientChanged(value: unknown): Result<ClientChanged["data"], EventError> {
  return readObject(value, (f) => {
    const client = f.required("client_id", (v) => readId(v, clientId));
    const status = f.required("status", readClientStatus);
    return client.ok && status.ok ? ok({ client_id: client.value, status: status.value }) : null;
  });
}

function readBlockCreated(value: unknown): Result<BlockCreated["data"], EventError> {
  return readObject(value, (f) => {
    const id = f.required("id", (v) => readId(v, blockId));
    const client = f.required("client_id", (v) => readId(v, clientId));
    const purchased = f.required("purchased", (v) => readIntegerFrom(v, 1, MAX_PARTS));
    const price = f.required("price", readSum);
    const purchasedOn = f.required("purchased_on", readDate);
    const expiresOn = f.required("expires_on", (v) => (v === null ? ok(null) : readDate(v)));
    return id.ok && client.ok && purchased.ok && price.ok && purchasedOn.ok && expiresOn.ok
      ? ok({
          id: id.value,
          client_id: client.value,
          purchased: purchased.value,
          price: price.value,
          purchased_on: purchasedOn.value,
          expires_on: expiresOn.value,
        })
      : null;
  });
}

function readLessonCreated(value: unknown): Result<LessonCreated["data"], EventError> {
  return readObject(value, (f) => {
    const id = f.required("id", (v) => readId(v, lessonId));
    const client = f.required("client_id", (v) => readId(v, clientId));
    const startsAt = f.required("starts_at", readTime);
    const duration = f.required("duration", (v) => readIntegerFrom(v, 1, MAX_DURATION));
    const note = f.required("note", readNotes);
    return id.ok && client.ok && startsAt.ok && duration.ok && note.ok
      ? ok({
          id: id.value,
          client_id: client.value,
          starts_at: startsAt.value,
          duration: duration.value,
          note: note.value,
        })
      : null;
  });
}

function readLessonCompleted(value: unknown): Result<LessonCompleted["data"], EventError> {
  return readObject(value, (f) => {
    const lesson = f.required("lesson_id", (v) => readId(v, lessonId));
    const occurredAt = f.required("occurred_at", readTime);
    return lesson.ok && occurredAt.ok
      ? ok({ lesson_id: lesson.value, occurred_at: occurredAt.value })
      : null;
  });
}

function readPart(value: unknown): Result<PaymentPart, EventError> {
  return readObject(value, (f) => {
    const block = f.required("block_id", (v) => (v === null ? ok(null) : readId(v, blockId)));
    const amount = f.required("amount", readSum);
    const lessons = f.required("lessons_count", (v) => readIntegerFrom(v, 0, MAX_PARTS));
    return block.ok && amount.ok && lessons.ok
      ? ok({ block_id: block.value, amount: amount.value, lessons_count: lessons.value })
      : null;
  });
}

// At least one part, and a total within the largest sum, as one typed payment
// is: it is never stored, so this is the only place to check it. Parts of one
// block are lawful and add up.
function readParts(value: unknown): Result<NonEmpty<PaymentPart>, EventError> {
  if (!Array.isArray(value)) {
    return fail({ kind: "type", expected: "array" });
  }
  const items: readonly unknown[] = value;
  const parts: PaymentPart[] = [];
  let total = ZERO_MONEY;
  for (const [i, item] of items.entries()) {
    const part = within(i, readPart(item));
    if (!part.ok) {
      return part;
    }
    const sum = addMoney(total, part.value.amount);
    if (!sum.ok || sum.value > MAX_SUM) {
      return fail({ kind: "range" });
    }
    total = sum.value;
    parts.push(part.value);
  }
  const [first, ...rest] = parts;
  return first === undefined ? fail({ kind: "empty" }) : ok([first, ...rest]);
}

function readPaymentRecorded(value: unknown): Result<PaymentRecorded["data"], EventError> {
  return readObject(value, (f) => {
    const id = f.required("id", (v) => readId(v, paymentId));
    const client = f.required("client_id", (v) => readId(v, clientId));
    const parts = f.nested("parts", readParts);
    const paidAt = f.required("paid_at", readTime);
    const receipt = f.required("receipt_status", readReceiptStatus);
    const note = f.required("note", readNotes);
    return id.ok && client.ok && parts.ok && paidAt.ok && receipt.ok && note.ok
      ? ok({
          id: id.value,
          client_id: client.value,
          parts: parts.value,
          paid_at: paidAt.value,
          receipt_status: receipt.value,
          note: note.value,
        })
      : null;
  });
}

function readPaymentChanged(value: unknown): Result<PaymentChanged["data"], EventError> {
  return readObject<PaymentChanged["data"]>(value, (f) => {
    const payment = f.required("payment_id", (v) => readId(v, paymentId));
    const receipt = f.optional("receipt_status", readReceiptStatus);
    const note = f.optional("note", readNotes);
    if (!(payment.ok && receipt.ok && note.ok)) {
      return null;
    }
    const target = { payment_id: payment.value };
    if (receipt.value === undefined) {
      return note.value === undefined
        ? fail({ kind: "empty" })
        : ok({ ...target, note: note.value });
    }
    return ok({
      ...target,
      receipt_status: receipt.value,
      ...(note.value === undefined ? {} : { note: note.value }),
    });
  });
}

// The reason is the master's text, so it is checked and limited as notes are.
function readEventVoided(value: unknown): Result<EventVoided["data"], EventError> {
  return readObject(value, (f) => {
    const event = f.required("event_id", (v) => readId(v, eventId));
    const reason = f.required("reason", readNotes);
    return event.ok && reason.ok ? ok({ event_id: event.value, reason: reason.value }) : null;
  });
}

// The whole event of a kind already known: the envelope and the data.
function readEvent<K extends JournalEvent["type"], D>(
  value: unknown,
  type: K,
  readData: NestedReader<D>,
): Result<Envelope & { readonly type: K; readonly data: D }, EventError> {
  return readObject(value, (f) => {
    const id = f.required("id", (v) => readId(v, eventId));
    const dev = f.required("dev", (v) => readId(v, deviceId));
    const seq = f.required("seq", (v) => readIntegerFrom(v, 1));
    const at = f.required("at", readHlc);
    const actor = f.required("actor", readActor);
    const src = f.required("src", readSource);
    f.required("type", readEventType);
    const data = f.nested("data", readData);
    return id.ok && dev.ok && seq.ok && at.ok && actor.ok && src.ok && data.ok
      ? ok({
          id: id.value,
          dev: dev.value,
          seq: seq.value,
          at: at.value,
          actor: actor.value,
          src: src.value,
          type,
          data: data.value,
        })
      : null;
  });
}

// The kind is told before everything else: the rest of the event depends on it.
export function decodeEvent(value: unknown): Result<JournalEvent, EventError> {
  if (!isPlainObject(value)) {
    return fail({ kind: "type", expected: "object" });
  }
  if (!Object.hasOwn(value, "type")) {
    return fail({ kind: "missing" }, "type");
  }
  const type = readEventType(Reflect.get(value, "type"));
  if (!type.ok) {
    return fail(type.error, "type");
  }
  switch (type.value) {
    case "client.created":
      return readEvent(value, type.value, readClientCreated);
    case "client.changed":
      return readEvent(value, type.value, readClientChanged);
    case "block.created":
      return readEvent(value, type.value, readBlockCreated);
    case "lesson.created":
      return readEvent(value, type.value, readLessonCreated);
    case "lesson.completed":
      return readEvent(value, type.value, readLessonCompleted);
    case "payment.recorded":
      return readEvent(value, type.value, readPaymentRecorded);
    case "payment.changed":
      return readEvent(value, type.value, readPaymentChanged);
    case "event.voided":
      return readEvent(value, type.value, readEventVoided);
    default: {
      const unknown: never = type.value;
      throw new Error(`decodeEvent: no reader for ${JSON.stringify(unknown)}`);
    }
  }
}
