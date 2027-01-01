// The environment snapshot from the real browser: it answers under the release
// CSP, survives JSON (it goes into a report as text), and carries exactly the
// fields of Env — a new one is added on purpose, here and in Env together.
import { assert, assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";
import { browserSources, envSnapshot } from "./env.ts";

const permissions = ["granted", "denied", "prompt", "unsupported"];

test("env: the real snapshot has exactly the known fields and survives JSON", async () => {
  const env = await envSnapshot("v-test", browserSources());
  assertEquals(JSON.parse(JSON.stringify(env)), env, "JSON round trip");
  assertEquals(Object.keys(env).sort(), [
    "at",
    "displayMode",
    "iosStandalone",
    "language",
    "online",
    "permissions",
    "secureContext",
    "serviceWorker",
    "storage",
    "userAgent",
    "version",
  ]);
  assertEquals(Object.keys(env.storage).sort(), ["persisted", "quota", "usage"]);
  assertEquals(Object.keys(env.permissions).sort(), ["camera", "notifications"]);
  assertEquals(env.version, "v-test");
  assertEquals(env.userAgent, navigator.userAgent);
  assert(env.displayMode !== "unknown", `display mode: ${env.displayMode}`);
  assert(env.secureContext, "the test page is served from 127.0.0.1, a secure context");
  assert(typeof env.storage.quota === "number", "Chromium gives a storage estimate");
  assert(permissions.includes(env.permissions.camera), `camera: ${env.permissions.camera}`);
  assert(
    permissions.includes(env.permissions.notifications),
    `notifications: ${env.permissions.notifications}`,
  );
  assert(
    env.permissions.notifications !== "unsupported",
    "Chromium answers a permission query for notifications",
  );
});
