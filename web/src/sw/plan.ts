// The service worker's decisions, without the worker: what the precache list
// may contain, what its cache is called, and where a request is answered
// from. Plain ES2023 (no DOM, no worker globals), so Deno tests it.
import { err, ok, type Result } from "../domain/result.ts";

export type ManifestFile = { readonly path: string; readonly sha256: string };

/** precache.json: the build version and every file to precache, by path relative to the scope. */
export type Manifest = { readonly version: string; readonly files: readonly ManifestFile[] };

const SHA256 = /^[0-9a-f]{64}$/;
// A path segment: not empty, not . or .., no separators, query, fragment or scheme.
const SEGMENT = /^[^/\\?#:]+$/;

function relativePath(path: string): boolean {
  return path.split("/").every((s) => SEGMENT.test(s) && s !== "." && s !== "..");
}

function parseFile(v: unknown, i: number): Result<ManifestFile, string> {
  if (typeof v !== "object" || v === null || !("path" in v) || !("sha256" in v)) {
    return err(`files[${i}]: not {path, sha256}`);
  }
  const { path, sha256 } = v;
  if (typeof path !== "string" || !relativePath(path)) {
    return err(`files[${i}]: path is not relative to the scope`);
  }
  if (typeof sha256 !== "string" || !SHA256.test(sha256)) {
    return err(`files[${i}]: sha256 is not 64 lower-case hex digits`);
  }
  return ok({ path, sha256 });
}

/** Validates the parsed precache.json. */
export function parseManifest(v: unknown): Result<Manifest, string> {
  if (typeof v !== "object" || v === null || !("version" in v) || !("files" in v)) {
    return err("precache list: not {version, files}");
  }
  const { version, files } = v;
  if (typeof version !== "string" || version === "") {
    return err("precache list: version is not a string");
  }
  if (!Array.isArray(files)) {
    return err("precache list: files is not a list");
  }
  const list: readonly unknown[] = files;
  const out: ManifestFile[] = [];
  for (const [i, f] of list.entries()) {
    const file = parseFile(f, i);
    if (!file.ok) {
      return file;
    }
    out.push(file.value);
  }
  return ok({ version, files: out });
}

const PREFIX = "z4ka-";

/** The cache of one build: named by the hash of its precache.json. */
export function cacheName(hash: string): string {
  return PREFIX + hash;
}

/** A cache this worker owns (of this or an older build). */
export function isOurCache(name: string): boolean {
  return name.startsWith(PREFIX) && name.length > PREFIX.length;
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type RouteRequest = {
  /** Path of the worker's scope, ending in "/". */
  readonly scopePath: string;
  readonly method: string;
  /** Request.mode: "navigate" for the page itself. */
  readonly mode: string;
  readonly sameOrigin: boolean;
  /** URL path of the request, without query or fragment. */
  readonly path: string;
};

export type Route =
  | { readonly kind: "page" }
  | { readonly kind: "file"; readonly rel: string }
  | { readonly kind: "network" };

/**
 * Where a request is answered from: "page" — the cached index.html (a
 * navigation to the scope root or to index.html, whatever the query);
 * "file" — the cached copy of a precached file; "network" — not ours.
 */
export function route(r: RouteRequest, known: (rel: string) => boolean): Route {
  if (!r.sameOrigin || r.method !== "GET" || !r.path.startsWith(r.scopePath)) {
    return { kind: "network" };
  }
  const rel = r.path.slice(r.scopePath.length);
  if (r.mode === "navigate" && (rel === "" || rel === "index.html")) {
    return { kind: "page" };
  }
  return known(rel) ? { kind: "file", rel } : { kind: "network" };
}
