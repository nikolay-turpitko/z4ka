import { assertEquals } from "../testing/assert.ts";
import { shouldRegister } from "./offline.ts";

Deno.test("shouldRegister: not in the Android shell, even though it is secure", () => {
  assertEquals(shouldRegister("appassets.androidplatform.net", true), false);
});

Deno.test("shouldRegister: not outside a secure context", () => {
  assertEquals(shouldRegister("192.168.0.16", false), false);
});

Deno.test("shouldRegister: a secure page elsewhere registers", () => {
  assertEquals(shouldRegister("127.0.0.1", true), true);
  assertEquals(shouldRegister("192.168.0.16", true), true);
});
