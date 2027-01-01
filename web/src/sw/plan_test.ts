import { assertEquals } from "../testing/assert.ts";
import { cacheName, hex, isOurCache, parseManifest, type RouteRequest, route } from "./plan.ts";

const SHA = "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881";
const known = (rel: string): boolean => rel === "app.js" || rel === "vendor/beercss/beer.min.css";

function req(over: Partial<RouteRequest>): RouteRequest {
  return {
    scopePath: "/",
    method: "GET",
    mode: "navigate",
    sameOrigin: true,
    path: "/",
    ...over,
  };
}

Deno.test("route: a navigation to the scope root or index.html is the page", () => {
  assertEquals(route(req({}), known), { kind: "page" });
  assertEquals(route(req({ path: "/index.html" }), known), { kind: "page" });
  // The worker passes url.pathname, so index.html?x arrives here as index.html.
  assertEquals(route(req({ scopePath: "/app/", path: "/app/" }), known), { kind: "page" });
  assertEquals(route(req({ scopePath: "/app/", path: "/app/index.html" }), known), {
    kind: "page",
  });
});

Deno.test("route: a known file of the scope comes from the cache", () => {
  assertEquals(route(req({ mode: "no-cors", path: "/app.js" }), known), {
    kind: "file",
    rel: "app.js",
  });
  assertEquals(
    route(
      req({ scopePath: "/app/", mode: "cors", path: "/app/vendor/beercss/beer.min.css" }),
      known,
    ),
    { kind: "file", rel: "vendor/beercss/beer.min.css" },
  );
});

Deno.test("route: everything else goes to the network", () => {
  // `/` fetched by a script is not a navigation: not the page.
  assertEquals(route(req({ mode: "cors" }), known), { kind: "network" });
  assertEquals(route(req({ method: "POST" }), known), { kind: "network" });
  assertEquals(route(req({ method: "POST", mode: "cors", path: "/app.js" }), known), {
    kind: "network",
  });
  assertEquals(route(req({ sameOrigin: false, path: "/app.js", mode: "cors" }), known), {
    kind: "network",
  });
  assertEquals(route(req({ sameOrigin: false }), known), { kind: "network" });
  // Outside the scope: a sibling path that only shares a prefix.
  assertEquals(route(req({ scopePath: "/app/", path: "/" }), known), { kind: "network" });
  assertEquals(route(req({ scopePath: "/app/", path: "/application/app.js" }), known), {
    kind: "network",
  });
  assertEquals(route(req({ scopePath: "/app/", path: "/app.js", mode: "cors" }), known), {
    kind: "network",
  });
  // In scope but not in the list (a dev server's own path, a subpage).
  assertEquals(route(req({ path: "/ca.crt", mode: "cors" }), known), { kind: "network" });
  assertEquals(route(req({ path: "/other.html" }), known), { kind: "network" });
});

const good = {
  version: "dev",
  files: [
    { path: "app.js", sha256: SHA },
    { path: "vendor/beercss/beer.min.css", sha256: SHA },
  ],
};

Deno.test("parseManifest: a valid list", () => {
  assertEquals(parseManifest(good), { ok: true, value: good });
  assertEquals(parseManifest({ version: "1", files: [] }).ok, true);
});

Deno.test("parseManifest: each invalid field is refused", () => {
  const bad: readonly unknown[] = [
    null,
    "x",
    [],
    { files: good.files },
    { version: 1, files: good.files },
    { version: "", files: good.files },
    { version: "dev" },
    { version: "dev", files: {} },
    { version: "dev", files: [null] },
    { version: "dev", files: [{ path: "app.js" }] },
    { version: "dev", files: [{ sha256: SHA }] },
    { version: "dev", files: [{ path: 1, sha256: SHA }] },
    { version: "dev", files: [{ path: "app.js", sha256: SHA.slice(1) }] },
    { version: "dev", files: [{ path: "app.js", sha256: SHA.toUpperCase() }] },
    { version: "dev", files: [{ path: "app.js", sha256: `${SHA.slice(1)}g` }] },
  ];
  for (const v of bad) {
    assertEquals(parseManifest(v).ok, false, `accepted ${JSON.stringify(v)}`);
  }
});

Deno.test("parseManifest: paths stay inside the scope", () => {
  for (const path of [
    "",
    "/app.js",
    "../app.js",
    "vendor/../../app.js",
    "vendor/..",
    "./app.js",
    "vendor//a.css",
    "vendor/",
    "https://example.org/app.js",
    "a\\b.js",
    "app.js?x",
    "app.js#x",
  ]) {
    const got = parseManifest({ version: "dev", files: [{ path, sha256: SHA }] });
    assertEquals(got.ok, false, `accepted path ${JSON.stringify(path)}`);
  }
});

Deno.test("cacheName and isOurCache", () => {
  assertEquals(cacheName("0123456789abcdef"), "z4ka-0123456789abcdef");
  assertEquals(isOurCache("z4ka-0123456789abcdef"), true);
  assertEquals(isOurCache(cacheName("ffff")), true);
  assertEquals(isOurCache("other-0123"), false);
  assertEquals(isOurCache("z4ka"), false);
  assertEquals(isOurCache("xz4ka-1"), false);
});

Deno.test("hex: lower case, two digits per byte", () => {
  assertEquals(hex(new Uint8Array([])), "");
  assertEquals(hex(new Uint8Array([0, 1, 15, 16, 171, 255])), "00010f10abff");
});
