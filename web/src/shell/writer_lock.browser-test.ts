// One writer: the first window holds the lock, a second one waits for it and
// says so. Web Locks are per origin, so
// two holders in one page stand in for two windows.
import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { holdWriterLock } from "./writer_lock.ts";

let locks = 0;

function lockName(): string {
  locks += 1;
  return `z4ka-test-lock-${locks}-${Date.now()}`;
}

// Lets the browser run what is queued: lock grants come as tasks.
function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 20));
}

test("writer lock: the first window gets it at once and does not wait", async () => {
  const name = lockName();
  let waited = false;
  const release = await holdWriterLock(navigator.locks, name, () => {
    waited = true;
  });
  assertEquals(waited, false);
  release();
});

test("writer lock: a second window waits, says so, and goes on when the first one leaves", async () => {
  const name = lockName();
  const releaseFirst = await holdWriterLock(navigator.locks, name, () => undefined);
  let waited = false;
  let held = false;
  const second = holdWriterLock(navigator.locks, name, () => {
    waited = true;
  }).then((release) => {
    held = true;
    return release;
  });
  await tick();
  assertEquals(waited, true, "the second window is told it waits");
  assertEquals(held, false, "the second window has no lock while the first holds it");
  releaseFirst();
  const releaseSecond = await second;
  assertEquals(held, true, "the second window got the lock");
  releaseSecond();
});

test("writer lock: without Web Locks (plain HTTP) the page goes on alone", async () => {
  let waited = false;
  const release = await holdWriterLock(undefined, lockName(), () => {
    waited = true;
  });
  assertEquals(waited, false);
  release();
});
