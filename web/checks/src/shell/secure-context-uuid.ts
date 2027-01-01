// expect: biome z4ka/no-secure-context-only
export function newId(): string {
  return crypto.randomUUID();
}
