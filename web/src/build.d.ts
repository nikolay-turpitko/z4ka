// Constants that esbuild substitutes at build time (--define, see Taskfile.yml).
// The version is passed in by the build, never read from VCS at runtime.
// Not visible to src/domain/ (tsconfig.domain.json does not include this file).
declare const __APP_VERSION__: string;
