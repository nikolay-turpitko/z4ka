// expect: biome z4ka/domain-no-as
export function count(x: unknown): number {
  return x as number;
}
