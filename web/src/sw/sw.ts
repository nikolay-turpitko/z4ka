// Service worker of the client: a second bundle entry (dist/sw.js), checked
// with the WebWorker library (tsconfig.sw.json). It lets the app start with
// no network: at install it fetches every file of precache.json into a cache
// of its own and then answers the page and those files from that cache.
//
// - Install checks the build: precache.json must hash to the value the build
//   put into this worker (__PRECACHE_HASH__), and every file to its SHA-256
//   from that list. A half-deployed site (new worker, old files) does not
//   install; the old worker keeps serving.
// - The cache is named by that hash: each build is a new worker and a new
//   cache, the old cache goes when the new worker activates.
// - The update is explicit: a new worker waits until every window of the app
//   is closed, or until the page posts {type: "SKIP_WAITING"}. Nothing posts
//   it on its own.
// - A cache miss or a broken cache falls back to the network: a bad cache
//   must never stop the app while online.
import { err, ok, type Result } from "../domain/result.ts";
import { cacheName, hex, isOurCache, parseManifest, route } from "./plan.ts";

const LIST = "precache.json";
const CACHE = cacheName(__PRECACHE_HASH__);

type Fetched = { readonly res: Response; readonly body: ArrayBuffer };

async function sha256(body: ArrayBuffer): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", body)));
}

async function fetchFile(url: string): Promise<Result<Fetched, string>> {
  try {
    const res = await fetch(url, { cache: "reload" });
    if (!res.ok) {
      return err(`${url}: HTTP ${res.status}`);
    }
    return ok({ res, body: await res.arrayBuffer() });
  } catch (e) {
    return err(`${url}: ${String(e)}`);
  }
}

// A fresh response with the same body and headers. Required, not cosmetic: a
// server may answer index.html with a redirect to ./ (Go's file server
// does), and a redirected response must not answer a navigation.
function clean(f: Fetched): Response {
  return new Response(f.body, {
    status: f.res.status,
    statusText: f.res.statusText,
    headers: f.res.headers,
  });
}

async function precache(scope: string): Promise<Result<null, string>> {
  const listUrl = new URL(LIST, scope).href;
  const list = await fetchFile(listUrl);
  if (!list.ok) {
    return list;
  }
  // The same bytes are hashed and parsed.
  if ((await sha256(list.value.body)).slice(0, 16) !== __PRECACHE_HASH__) {
    return err(`${LIST} does not belong to this worker: the site is half-deployed`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(list.value.body));
  } catch {
    return err(`${LIST} is not JSON`);
  }
  const manifest = parseManifest(parsed);
  if (!manifest.ok) {
    return manifest;
  }
  const cache = await caches.open(CACHE);
  for (const f of manifest.value.files) {
    const url = new URL(f.path, scope).href;
    const got = await fetchFile(url);
    if (!got.ok) {
      return got;
    }
    if ((await sha256(got.value.body)) !== f.sha256) {
      return err(`${f.path}: SHA-256 differs from ${LIST}: the site is half-deployed`);
    }
    await cache.put(url, clean(got.value));
  }
  await cache.put(listUrl, clean(list.value));
  return ok(null);
}

// The browser's contract: install fails by a rejected promise.
async function installAll(sw: ServiceWorkerGlobalScope): Promise<void> {
  const done = await precache(sw.registration.scope);
  if (!done.ok) {
    await caches.delete(CACHE);
    throw new Error(`service worker install: ${done.error}`);
  }
}

async function activate(sw: ServiceWorkerGlobalScope): Promise<void> {
  for (const name of await caches.keys()) {
    if (isOurCache(name) && name !== CACHE) {
      await caches.delete(name);
    }
  }
  await sw.clients.claim();
}

async function answer(request: Request, key: string): Promise<Response> {
  try {
    // caches.match does not create the cache when it is gone.
    const hit = await caches.match(key, { cacheName: CACHE });
    if (hit !== undefined) {
      return hit;
    }
  } catch {
    // A broken cache: the network answers.
  }
  return fetch(request);
}

function start(sw: ServiceWorkerGlobalScope): void {
  sw.addEventListener("install", (e) => {
    e.waitUntil(installAll(sw));
  });
  sw.addEventListener("activate", (e) => {
    e.waitUntil(activate(sw));
  });
  sw.addEventListener("message", (e) => {
    const data: unknown = e.data;
    if (typeof data === "object" && data !== null && "type" in data) {
      if (data.type === "SKIP_WAITING") {
        e.waitUntil(sw.skipWaiting());
      }
    }
  });
  // Kept even where navigation preload or a cache-only start would do: iOS
  // needs a fetch handler to start the app offline.
  sw.addEventListener("fetch", (e) => {
    const url = new URL(e.request.url);
    const scope = new URL(sw.registration.scope);
    // The list is in the cache, not in memory, and a fetch event must decide
    // synchronously: every path of the scope counts as known, and a path the
    // cache does not hold goes to the network in answer().
    const r = route(
      {
        scopePath: scope.pathname,
        method: e.request.method,
        mode: e.request.mode,
        sameOrigin: url.origin === scope.origin,
        path: url.pathname,
      },
      () => true,
    );
    if (r.kind === "page") {
      e.respondWith(answer(e.request, new URL("index.html", scope).href));
    } else if (r.kind === "file") {
      e.respondWith(answer(e.request, new URL(r.rel, scope).href));
    }
  });
}

const scope = self;
if (scope instanceof ServiceWorkerGlobalScope) {
  start(scope);
}
