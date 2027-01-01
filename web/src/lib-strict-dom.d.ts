// DOM part of lib-strict.d.ts (not visible to src/domain/, which has no DOM).
interface Body {
  json(): Promise<unknown>;
}
