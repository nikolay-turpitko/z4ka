// Codec: JSON on the boundary and single-value validators.
import { assertEquals } from "../testing/assert.ts";
import type { Choices } from "./codec.ts";
import {
  parseJson,
  readActor,
  readAlias,
  readChoice,
  readDate,
  readEventType,
  readHlc,
  readId,
  readInteger,
  readIntegerFrom,
  readMoney,
  readNotes,
  readReceiptStatus,
  readSource,
  readSum,
  readTime,
} from "./codec.ts";
import { clientId } from "./ids.brand.ts";

const JSON_ERROR = { ok: false, error: { kind: "json" } };
const INTEGER_ERROR = { ok: false, error: { kind: "integer" } };
const RANGE_ERROR = { ok: false, error: { kind: "range" } };
const TYPE_NUMBER = { ok: false, error: { kind: "type", expected: "number" } };
const TYPE_STRING = { ok: false, error: { kind: "type", expected: "string" } };
const CHOICE_ERROR = { ok: false, error: { kind: "choice" } };
const GOOD = "3f2b8c1e-9d4a-4e6b-8f0a-1c2d3e4f5a6b";
const T_HLC = Date.UTC(2026, 11, 15, 10, 7, 30) * 1024;

Deno.test("parseJson rejects text that is not JSON", () => {
  assertEquals(parseJson("{"), JSON_ERROR);
});

Deno.test("parseJson rejects every non-JSON text", () => {
  for (const text of ["", "undefined", "'a'"]) {
    assertEquals(parseJson(text), JSON_ERROR, text);
  }
});

Deno.test("parseJson keeps null and arrays", () => {
  assertEquals(parseJson("null"), { ok: true, value: null });
  assertEquals(parseJson('[1,"a"]'), { ok: true, value: [1, "a"] });
});

Deno.test("readInteger accepts safe integers", () => {
  for (const n of [9007199254740991, -9007199254740991, 0]) {
    assertEquals(readInteger(n), { ok: true, value: n }, String(n));
  }
});

Deno.test("readInteger rejects numbers outside the safe range", () => {
  for (const n of [2 ** 53, -(2 ** 53), 0.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assertEquals(readInteger(n), INTEGER_ERROR, String(n));
  }
});

Deno.test("readInteger and what is built on it reject -0: JSON would write 0", () => {
  for (const read of [readInteger, readTime, readMoney, readHlc]) {
    assertEquals(read(-0), INTEGER_ERROR, read.name);
  }
});

Deno.test("readIntegerFrom rejects a number below the least or above the largest", () => {
  assertEquals(readIntegerFrom(1, 1), { ok: true, value: 1 });
  assertEquals(readIntegerFrom(0, 1), RANGE_ERROR);
  assertEquals(readIntegerFrom(5, 1, 5), { ok: true, value: 5 });
  assertEquals(readIntegerFrom(6, 1, 5), RANGE_ERROR);
  assertEquals(readIntegerFrom(0.5, 1), INTEGER_ERROR);
  assertEquals(readIntegerFrom("1", 1), TYPE_NUMBER);
});

Deno.test("readInteger rejects non-numbers", () => {
  for (const value of ["5", null, true, [], {}]) {
    assertEquals(readInteger(value), TYPE_NUMBER, JSON.stringify(value));
  }
});

Deno.test("parseJson rounds 2^53+1, and readInteger catches it", () => {
  const parsed = parseJson("9007199254740993");
  assertEquals(parsed, { ok: true, value: 9007199254740992 });
  if (parsed.ok) {
    assertEquals(readInteger(parsed.value), INTEGER_ERROR);
  }
});

Deno.test("parseJson keeps a safe negative integer", () => {
  const parsed = parseJson("-9007199254740991");
  if (parsed.ok) {
    assertEquals(readInteger(parsed.value), { ok: true, value: -9007199254740991 });
  } else {
    assertEquals(parsed, { ok: true, value: 0 });
  }
});

Deno.test("readTime accepts a moment and rejects bad numbers and types", () => {
  assertEquals(readTime(Date.UTC(2026, 11, 11, 9, 0)), { ok: true, value: 1_796_979_600_000 });
  assertEquals(readTime(2 ** 53), INTEGER_ERROR);
  assertEquals(readTime(8_640_000_000_000_001), RANGE_ERROR);
  assertEquals(readTime("1796979600000"), TYPE_NUMBER);
});

Deno.test("readDate checks the type, then the date", () => {
  assertEquals(readDate("2026-12-16"), { ok: true, value: "2026-12-16" });
  assertEquals(readDate("2026-02-29"), {
    ok: false,
    error: { kind: "date", error: { kind: "day" } },
  });
  assertEquals(readDate("16.12.2026"), {
    ok: false,
    error: { kind: "date", error: { kind: "format" } },
  });
  assertEquals(readDate(T_HLC), TYPE_STRING);
});

Deno.test("readMoney accepts sums and rejects bad numbers and types", () => {
  assertEquals(readMoney(100_000), { ok: true, value: 100_000 });
  assertEquals(readMoney(-9007199254740991), { ok: true, value: -9007199254740991 });
  assertEquals(readMoney(2 ** 53), INTEGER_ERROR);
  assertEquals(readMoney(0.5), INTEGER_ERROR);
  assertEquals(readMoney("100"), TYPE_NUMBER);
});

Deno.test("readSum is money from zero to the largest sum", () => {
  assertEquals(readSum(0), { ok: true, value: 0 });
  assertEquals(readSum(100_000_000_000), { ok: true, value: 100_000_000_000 });
  assertEquals(readSum(-1), RANGE_ERROR);
  assertEquals(readSum(100_000_000_001), RANGE_ERROR);
  assertEquals(readSum(0.5), INTEGER_ERROR);
});

Deno.test("readId checks the type, then the id itself", () => {
  assertEquals(readId(GOOD, clientId), { ok: true, value: GOOD });
  assertEquals(readId(GOOD.toUpperCase(), clientId), {
    ok: false,
    error: { kind: "id", error: { kind: "format" } },
  });
  assertEquals(readId("00000000-0000-0000-0000-000000000000", clientId), {
    ok: false,
    error: { kind: "id", error: { kind: "nil" } },
  });
  for (const value of [42, null]) {
    assertEquals(readId(value, clientId), TYPE_STRING, JSON.stringify(value));
  }
});

Deno.test("readAlias checks text and type", () => {
  assertEquals(readAlias("Мощный лев"), { ok: true, value: "Мощный лев" });
  assertEquals(readAlias("   "), {
    ok: false,
    error: { kind: "text", error: { kind: "empty", at: 0 } },
  });
  assertEquals(readAlias("a\nb"), {
    ok: false,
    error: { kind: "text", error: { kind: "newline", at: 1 } },
  });
  assertEquals(readAlias(42), TYPE_STRING);
});

Deno.test("readNotes checks text without normalizing it", () => {
  assertEquals(readNotes(""), { ok: true, value: "" });
  assertEquals(readNotes("a\nb"), { ok: true, value: "a\nb" });
  assertEquals(readNotes(" a\n"), { ok: true, value: " a\n" });
  assertEquals(readNotes("a\r\nb"), {
    ok: false,
    error: { kind: "text", error: { kind: "control", at: 1 } },
  });
  assertEquals(readNotes("\u202e"), {
    ok: false,
    error: { kind: "text", error: { kind: "bidi", at: 0 } },
  });
});

Deno.test("readAlias rejects an alias over the length limit", () => {
  assertEquals(readAlias("а".repeat(65)), {
    ok: false,
    error: { kind: "text", error: { kind: "too_long", at: 64 } },
  });
});

Deno.test("readNotes rejects notes over the length limit", () => {
  assertEquals(readNotes("а".repeat(2001)), {
    ok: false,
    error: { kind: "text", error: { kind: "too_long", at: 2000 } },
  });
});

Deno.test("readActor accepts the three actors", () => {
  for (const actor of ["master", "client", "guest"]) {
    assertEquals(readActor(actor), { ok: true, value: actor }, actor);
  }
});

Deno.test("readActor rejects unknown strings, case and spaces", () => {
  for (const value of [
    "Master",
    "",
    " master",
    "toString",
    "__proto__",
    "constructor",
    "hasOwnProperty",
  ]) {
    assertEquals(readActor(value), CHOICE_ERROR, value);
  }
});

Deno.test("readActor rejects non-strings", () => {
  for (const value of [null, 1, undefined, ["master"], {}]) {
    assertEquals(readActor(value), TYPE_STRING, JSON.stringify(value));
  }
});

Deno.test("readSource accepts the five sources", () => {
  for (const source of ["tap", "qr", "file", "p2p", "manual_fix"]) {
    assertEquals(readSource(source), { ok: true, value: source }, source);
  }
});

Deno.test("readSource rejects a dashed spelling, a value of another list and non-strings", () => {
  assertEquals(readSource("manual-fix"), CHOICE_ERROR);
  assertEquals(readSource("master"), CHOICE_ERROR);
  assertEquals(readSource(1), TYPE_STRING);
});

Deno.test("readEventType accepts the seven event kinds of the journal", () => {
  for (const type of [
    "client.created",
    "block.created",
    "lesson.created",
    "lesson.completed",
    "payment.recorded",
    "payment.changed",
    "event.voided",
  ]) {
    assertEquals(readEventType(type), { ok: true, value: type }, type);
  }
});

Deno.test("readEventType rejects kinds outside the list, case and non-strings", () => {
  for (const type of ["lesson.no_show", "client.archived", "Client.created", "toString"]) {
    assertEquals(readEventType(type), { ok: false, error: { kind: "unknown_type" } }, type);
  }
  assertEquals(readEventType(null), TYPE_STRING);
});

Deno.test("readReceiptStatus accepts the three statuses and no other", () => {
  for (const status of ["none", "pending", "issued"]) {
    assertEquals(readReceiptStatus(status), { ok: true, value: status }, status);
  }
  assertEquals(readReceiptStatus("given"), CHOICE_ERROR);
  assertEquals(readReceiptStatus(null), TYPE_STRING);
});

Deno.test("readChoice checks the type, then the value", () => {
  const choices: Choices<"yes" | "no"> = { yes: "yes", no: "no" };
  assertEquals(readChoice("no", choices), { ok: true, value: "no" });
  assertEquals(readChoice("maybe", choices), CHOICE_ERROR);
});

Deno.test("readHlc checks the type, then the clock value", () => {
  assertEquals(readHlc(T_HLC), { ok: true, value: T_HLC });
  assertEquals(readHlc("1"), TYPE_NUMBER);
  for (const value of [1.5, -1, 2 ** 53]) {
    assertEquals(readHlc(value), INTEGER_ERROR, String(value));
  }
});
