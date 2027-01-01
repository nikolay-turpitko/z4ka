// Ids come from crypto.getRandomValues, not crypto.randomUUID: the second
// exists only in a secure context, so the page opened over plain HTTP on the
// LAN (a phone during development) stopped before the first render.
import { eventId } from "../domain/ids.brand.ts";
import { assertEquals } from "../testing/assert.ts";
import { uuidV4 } from "./uuid.ts";

function fill(byte: number): (bytes: Uint8Array<ArrayBuffer>) => Uint8Array<ArrayBuffer> {
  return (bytes) => bytes.fill(byte);
}

Deno.test("uuidV4: version and variant bits over the random bytes", () => {
  assertEquals(uuidV4(fill(0x00)), "00000000-0000-4000-8000-000000000000");
  assertEquals(uuidV4(fill(0xff)), "ffffffff-ffff-4fff-bfff-ffffffffffff");
});

Deno.test("uuidV4: byte order and lower-case hex", () => {
  const counting = (bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> => {
    bytes.forEach((_, i) => {
      bytes[i] = i * 17;
    });
    return bytes;
  };
  assertEquals(uuidV4(counting), "00112233-4455-4677-8899-aabbccddeeff");
});

Deno.test("uuidV4: an event id accepts it", () => {
  assertEquals(eventId(uuidV4(fill(0xa5))).ok, true);
});
