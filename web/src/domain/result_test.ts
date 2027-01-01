// Result<T, E>: expected errors are values, `throw` is a program error.
import { assertEquals } from "../testing/assert.ts";
import { err, ok, type Result } from "./result.ts";

function half(n: number): Result<number, "odd"> {
  return n % 2 === 0 ? ok(n / 2) : err("odd");
}

Deno.test("ok carries the value", () => {
  assertEquals(ok(42), { ok: true, value: 42 });
});

Deno.test("err carries the error", () => {
  assertEquals(err("bad id"), { ok: false, error: "bad id" });
});

Deno.test("checking .ok narrows to value or error", () => {
  const seen: string[] = [];
  for (const n of [4, 3]) {
    const r = half(n);
    if (r.ok) {
      seen.push(`value ${r.value}`);
    } else {
      seen.push(`error ${r.error}`);
    }
  }
  assertEquals(seen, ["value 2", "error odd"]);
});
