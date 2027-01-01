// The environment snapshot of a support report: what each probe turns into,
// and that a failing probe leaves a gap instead of an exception.
import { assertEquals } from "../testing/assert.ts";
import { type EnvSources, envSnapshot } from "./env.ts";

function sources(over: Partial<EnvSources> = {}): EnvSources {
  return {
    now: () => Date.UTC(2026, 11, 12, 6, 0),
    userAgent: "UA",
    language: "ru-RU",
    displayMode: (m) => m === "browser",
    iosStandalone: null,
    online: true,
    secureContext: true,
    persisted: () => Promise.resolve(true),
    estimate: () => Promise.resolve({ usage: 1024, quota: 10_000_000 }),
    serviceWorker: "controlled",
    permission: (name) => Promise.resolve(name === "camera" ? "granted" : "prompt"),
    ...over,
  };
}

Deno.test("envSnapshot: every probe answers", async () => {
  assertEquals(await envSnapshot("v1", sources()), {
    version: "v1",
    at: "2026-12-12T06:00:00.000Z",
    userAgent: "UA",
    language: "ru-RU",
    displayMode: "browser",
    iosStandalone: null,
    online: true,
    secureContext: true,
    storage: { persisted: true, usage: 1024, quota: 10_000_000 },
    serviceWorker: "controlled",
    permissions: { camera: "granted", notifications: "prompt" },
  });
});

Deno.test("envSnapshot: missing and failing probes give gaps, not an exception", async () => {
  const fail = () => Promise.reject(new Error("SecurityError"));
  const missing = await envSnapshot(
    "v1",
    sources({ persisted: null, estimate: null, permission: null }),
  );
  const failing = await envSnapshot(
    "v1",
    sources({ persisted: fail, estimate: fail, permission: fail }),
  );
  for (const env of [missing, failing]) {
    assertEquals(env.storage, { persisted: null, usage: null, quota: null });
    assertEquals(env.permissions, { camera: "unsupported", notifications: "unsupported" });
  }
});

Deno.test("envSnapshot: an estimate without a field or with a non-number keeps a gap", async () => {
  const env = await envSnapshot(
    "v1",
    sources({ estimate: () => Promise.resolve({ usage: Number.NaN }) }),
  );
  assertEquals(env.storage, { persisted: true, usage: null, quota: null });
});

Deno.test("envSnapshot: a permission state the snapshot does not know is unsupported", async () => {
  const env = await envSnapshot("v1", sources({ permission: () => Promise.resolve("ask-later") }));
  assertEquals(env.permissions, { camera: "unsupported", notifications: "unsupported" });
});

Deno.test("envSnapshot: display mode is the first match, the installed app before the browser", async () => {
  const both = await envSnapshot(
    "v1",
    sources({ displayMode: (m) => m === "standalone" || m === "browser" }),
  );
  assertEquals(both.displayMode, "standalone");
  const none = await envSnapshot("v1", sources({ displayMode: () => false }));
  assertEquals(none.displayMode, "unknown");
});
