// Branded domain ids: the format check and one constructor per entity.
import { assertEquals } from "../testing/assert.ts";
import {
  blockId,
  clientId,
  deviceId,
  eventId,
  type IdError,
  lessonId,
  parseId,
  paymentId,
  placeId,
  seriesId,
  serviceId,
  workspaceId,
} from "./ids.brand.ts";
import type { Result } from "./result.ts";

const GOOD = "3f2b8c1e-9d4a-4e6b-8f0a-1c2d3e4f5a6b";
const DEVICE = "de000000-0000-4000-8000-000000000000";

Deno.test("deviceId accepts a canonical UUID and rejects nil", () => {
  const good = deviceId(DEVICE);
  assertEquals(good.ok ? good.value : "error", DEVICE);
  assertEquals(kindOf(deviceId("00000000-0000-0000-0000-000000000000")), "nil");
  assertEquals(kindOf(deviceId(DEVICE.toUpperCase())), "format");
});

const rejected: ReadonlyArray<readonly [string, string]> = [
  ["uppercase", GOOD.toUpperCase()],
  ["no dashes", GOOD.replaceAll("-", "")],
  ["braces", `{${GOOD}}`],
  ["urn", `urn:uuid:${GOOD}`],
  ["trailing space", `${GOOD} `],
  ["one character short", GOOD.slice(0, -1)],
  ["one character long", `${GOOD}0`],
  ["g inside", GOOD.replace("3f", "gf")],
  ["empty", ""],
];

function kindOf(result: Result<string, IdError>): string {
  return result.ok ? "ok" : result.error.kind;
}

for (const [name, raw] of rejected) {
  Deno.test(`format rejected: ${name}`, () => {
    assertEquals(kindOf(parseId(raw)), "format");
  });
}

Deno.test("nil rejected: zero uuid", () => {
  assertEquals(kindOf(parseId("00000000-0000-0000-0000-000000000000")), "nil");
});

Deno.test("format accepted: canonical lowercase uuid", () => {
  const result = parseId(GOOD);
  assertEquals(result.ok ? result.value : "error", GOOD);
});

const constructors: ReadonlyArray<readonly [string, (raw: string) => Result<string, IdError>]> = [
  ["workspaceId", workspaceId],
  ["clientId", clientId],
  ["serviceId", serviceId],
  ["placeId", placeId],
  ["seriesId", seriesId],
  ["lessonId", lessonId],
  ["blockId", blockId],
  ["paymentId", paymentId],
  ["eventId", eventId],
  ["deviceId", deviceId],
];

for (const [name, make] of constructors) {
  Deno.test(`${name} accepts a good uuid`, () => {
    const result = make(GOOD);
    assertEquals(result.ok ? result.value : "error", GOOD);
  });
}
