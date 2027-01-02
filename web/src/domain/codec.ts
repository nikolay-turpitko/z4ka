// Codec: the strict boundary. Data from JSON, a file, storage or an exchange
// arrives as `unknown`; each validator returns a typed value or an explicit
// error. Values are checked, never repaired.
import { type CalendarDate, calendarDate, type DateError } from "./date.brand.ts";
import { type Hlc, hlc } from "./hlc.brand.ts";
import type { IdError } from "./ids.brand.ts";
import type { Actor, ClientStatus, JournalEvent, ReceiptStatus, Source } from "./journal.ts";
import { MAX_SUM, type Money, money } from "./money.brand.ts";
import { err, ok, type Result } from "./result.ts";
import { checkAlias, checkNotes, type TextError } from "./text.ts";
import { type Time, time } from "./time.brand.ts";

export type DecodeError =
  | { readonly kind: "json" }
  | { readonly kind: "type"; readonly expected: "string" | "number" | "array" | "object" }
  | { readonly kind: "missing" }
  | { readonly kind: "unknown_field" }
  | { readonly kind: "unknown_type" }
  | { readonly kind: "empty" }
  | { readonly kind: "integer" }
  | { readonly kind: "range" }
  | { readonly kind: "id"; readonly error: IdError }
  | { readonly kind: "date"; readonly error: DateError }
  | { readonly kind: "text"; readonly error: TextError }
  | { readonly kind: "choice" };

// `JSON.parse` is not trusted: a number beyond ±(2^53-1) is rounded silently,
// so the caller checks the result again with `readInteger` and friends, or the
// whole event with `decodeEvent` (event_codec.ts).
export function parseJson(text: string): Result<unknown, DecodeError> {
  try {
    return ok(JSON.parse(text));
  } catch {
    return err({ kind: "json" });
  }
}

// Every number of an event goes through here. -0 is refused: JSON writes it as
// 0, so it would not come back the same.
export function readInteger(value: unknown): Result<number, DecodeError> {
  if (typeof value !== "number") {
    return err({ kind: "type", expected: "number" });
  }
  if (!Number.isSafeInteger(value) || Object.is(value, -0)) {
    return err({ kind: "integer" });
  }
  return ok(value);
}

export function readIntegerFrom(
  value: unknown,
  min: number,
  max: number = Number.MAX_SAFE_INTEGER,
): Result<number, DecodeError> {
  const n = readInteger(value);
  return n.ok && (n.value < min || n.value > max) ? err({ kind: "range" }) : n;
}

export function readTime(value: unknown): Result<Time, DecodeError> {
  const n = readInteger(value);
  if (!n.ok) {
    return n;
  }
  const parsed = time(n.value);
  return parsed.ok ? parsed : err({ kind: "range" });
}

export function readDate(value: unknown): Result<CalendarDate, DecodeError> {
  if (typeof value !== "string") {
    return err({ kind: "type", expected: "string" });
  }
  const parsed = calendarDate(value);
  return parsed.ok ? parsed : err({ kind: "date", error: parsed.error });
}

export function readMoney(value: unknown): Result<Money, DecodeError> {
  const n = readInteger(value);
  if (!n.ok) {
    return n;
  }
  const parsed = money(n.value);
  return parsed.ok ? parsed : err({ kind: "integer" });
}

// A price or a payment: money from zero to the largest sum.
export function readSum(value: unknown): Result<Money, DecodeError> {
  const sum = readMoney(value);
  return sum.ok && (sum.value < 0 || sum.value > MAX_SUM) ? err({ kind: "range" }) : sum;
}

export function readHlc(value: unknown): Result<Hlc, DecodeError> {
  const n = readInteger(value);
  if (!n.ok) {
    return n;
  }
  const parsed = hlc(n.value);
  return parsed.ok ? parsed : err({ kind: "integer" });
}

export function readId<T>(
  value: unknown,
  make: (raw: string) => Result<T, IdError>,
): Result<T, DecodeError> {
  if (typeof value !== "string") {
    return err({ kind: "type", expected: "string" });
  }
  const parsed = make(value);
  return parsed.ok ? parsed : err({ kind: "id", error: parsed.error });
}

export function readAlias(value: unknown): Result<string, DecodeError> {
  if (typeof value !== "string") {
    return err({ kind: "type", expected: "string" });
  }
  const parsed = checkAlias(value);
  return parsed.ok ? parsed : err({ kind: "text", error: parsed.error });
}

export function readNotes(value: unknown): Result<string, DecodeError> {
  if (typeof value !== "string") {
    return err({ kind: "type", expected: "string" });
  }
  const parsed = checkNotes(value);
  return parsed.ok ? parsed : err({ kind: "text", error: parsed.error });
}

// A table maps each allowed value to itself, so a missing key, a typo or an
// extra value fails to compile, and a lookup needs neither `as` nor `in`.
export type Choices<T extends string> = { readonly [K in T]: K };

const ACTORS: Choices<Actor> = { master: "master", client: "client", guest: "guest" };

const SOURCES: Choices<Source> = {
  tap: "tap",
  qr: "qr",
  file: "file",
  p2p: "p2p",
  manual_fix: "manual_fix",
};

const RECEIPT_STATUSES: Choices<ReceiptStatus> = {
  none: "none",
  pending: "pending",
  issued: "issued",
};

const CLIENT_STATUSES: Choices<ClientStatus> = { active: "active", archived: "archived" };

const EVENT_TYPES: Choices<JournalEvent["type"]> = {
  "client.created": "client.created",
  "client.changed": "client.changed",
  "block.created": "block.created",
  "lesson.created": "lesson.created",
  "lesson.completed": "lesson.completed",
  "payment.recorded": "payment.recorded",
  "payment.changed": "payment.changed",
  "event.voided": "event.voided",
};

export function readChoice<T extends string>(
  value: unknown,
  choices: Choices<T>,
): Result<T, DecodeError> {
  if (typeof value !== "string") {
    return err({ kind: "type", expected: "string" });
  }
  for (const choice of Object.values<T>(choices)) {
    if (choice === value) {
      return ok(choice);
    }
  }
  return err({ kind: "choice" });
}

export function readActor(value: unknown): Result<Actor, DecodeError> {
  return readChoice(value, ACTORS);
}

export function readSource(value: unknown): Result<Source, DecodeError> {
  return readChoice(value, SOURCES);
}

export function readReceiptStatus(value: unknown): Result<ReceiptStatus, DecodeError> {
  return readChoice(value, RECEIPT_STATUSES);
}

export function readClientStatus(value: unknown): Result<ClientStatus, DecodeError> {
  return readChoice(value, CLIENT_STATUSES);
}

// A kind outside the list is an error of its own: an event of a newer version,
// not a typo in a value.
export function readEventType(value: unknown): Result<JournalEvent["type"], DecodeError> {
  const type = readChoice(value, EVENT_TYPES);
  return !type.ok && type.error.kind === "choice" ? err({ kind: "unknown_type" }) : type;
}
