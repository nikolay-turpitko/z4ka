// One write at a time: a write that reads the journal and appends to it runs
// only after the one before has finished, whether it ended well or not.
import { assertEquals } from "../testing/assert.ts";
import { serial } from "./serial.ts";

Deno.test("serial: the second runs after the first has finished", async () => {
  const run = serial();
  const seen: string[] = [];
  let release = (): void => undefined;
  const first = run(async () => {
    seen.push("first starts");
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    seen.push("first ends");
    return 1;
  });
  const second = run(() => {
    seen.push("second starts");
    return Promise.resolve(2);
  });
  await Promise.resolve();
  await Promise.resolve();
  assertEquals(seen, ["first starts"]);
  release();
  assertEquals(await Promise.all([first, second]), [1, 2]);
  assertEquals(seen, ["first starts", "first ends", "second starts"]);
});

Deno.test("serial: a failed write gives its error and the next still runs", async () => {
  const run = serial();
  const failed = run(() => Promise.reject(new Error("boom")));
  const next = run(() => Promise.resolve("next"));
  let error = "";
  try {
    await failed;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  assertEquals(error, "boom");
  assertEquals(await next, "next");
});
