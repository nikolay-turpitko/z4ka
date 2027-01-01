import { assertEquals } from "../testing/assert.ts";
import { test } from "../testing/browser.ts";

// The browser tests run under the release CSP (cmd/browsertest serves it as a
// header); these tests pin the parts of it the app depends on.

// A 1 x 1 PNG, the same kind of data: URL Beer CSS keeps in its --image.
const pixel =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWJiYGAQBgAAAP//ZyYa+wAAAAZJREFUAwAAIgAWeX9MsQAAAABJRU5ErkJggg==";

test("csp: a data: image loads (img-src 'self' data:)", async () => {
  const img = new Image();
  const loaded = await new Promise<boolean>((resolve) => {
    img.addEventListener("load", () => resolve(true));
    img.addEventListener("error", () => resolve(false));
    img.src = pixel;
  });
  assertEquals(loaded, true);
});

test("csp: code from strings is refused (no 'unsafe-eval')", () => {
  let refused = false;
  try {
    new Function("return 1");
  } catch (e) {
    refused = e instanceof EvalError;
  }
  assertEquals(refused, true);
});
