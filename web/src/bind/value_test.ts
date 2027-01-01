import { assertEquals } from "../testing/assert.ts";
import { shouldWrite } from "./value.ts";

Deno.test("shouldWrite: a field bind has not filled yet takes the view value", () => {
  assertEquals(shouldWrite(undefined, "", false), true);
  assertEquals(shouldWrite(undefined, "из разметки", false), true);
  assertEquals(shouldWrite(undefined, false, false), true);
});

Deno.test("shouldWrite: a field still showing what bind wrote takes the new value", () => {
  assertEquals(shouldWrite("500", "500", false), true);
  assertEquals(shouldWrite(true, true, false), true);
});

Deno.test("shouldWrite: a field the master changed keeps the master's value", () => {
  assertEquals(shouldWrite("500", "5000", false), false);
  assertEquals(shouldWrite("", "Маша", false), false);
  assertEquals(shouldWrite(false, true, false), false);
});

Deno.test("shouldWrite: a field in focus is never overwritten", () => {
  assertEquals(shouldWrite(undefined, "", true), false);
  assertEquals(shouldWrite("500", "500", true), false);
  assertEquals(shouldWrite("500", "5000", true), false);
});
