// Constant that esbuild substitutes in the service worker (--define, task sw
// in Taskfile.yml): the first 16 hex digits of the SHA-256 of precache.json.
// Visible only to the worker (tsconfig.sw.json).
declare const __PRECACHE_HASH__: string;
