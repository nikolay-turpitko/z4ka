// persist() at every start: asked when not
// yet granted, the result shown in the settings; without the Storage API
// (plain HTTP) the state is unknown.
import { assertEquals } from "../testing/assert.ts";
import { protectStorage } from "./persist.ts";

function fake(persisted: boolean, grant: boolean) {
  const calls: string[] = [];
  return {
    calls,
    storage: {
      persisted() {
        calls.push("persisted");
        return Promise.resolve(persisted);
      },
      persist() {
        calls.push("persist");
        return Promise.resolve(grant);
      },
    },
  };
}

Deno.test("protectStorage: already protected — not asked again", async () => {
  const f = fake(true, false);
  assertEquals(await protectStorage(f.storage), "persisted");
  assertEquals(f.calls, ["persisted"]);
});

Deno.test("protectStorage: not protected — asked, and granted", async () => {
  const f = fake(false, true);
  assertEquals(await protectStorage(f.storage), "persisted");
  assertEquals(f.calls, ["persisted", "persist"]);
});

Deno.test("protectStorage: not protected — asked, and refused", async () => {
  const f = fake(false, false);
  assertEquals(await protectStorage(f.storage), "not-persisted");
});

Deno.test("protectStorage: no Storage API — unknown", async () => {
  assertEquals(await protectStorage(undefined), "unknown");
});

Deno.test("protectStorage: a failing Storage API — unknown, not a broken start", async () => {
  const storage = {
    persisted: () => Promise.reject(new Error("no")),
    persist: () => Promise.resolve(true),
  };
  assertEquals(await protectStorage(storage), "unknown");
});

// In the Android shell the data sits in the app's own storage: the browser's
// eviction does not reach it, and persist() there answers false. The page
// says what does erase it instead of a false alarm.
Deno.test("protectStorage: the Android shell — the app's own storage, not asked", async () => {
  const f = fake(false, false);
  assertEquals(await protectStorage(f.storage, true), "app");
  assertEquals(f.calls, []);
});
