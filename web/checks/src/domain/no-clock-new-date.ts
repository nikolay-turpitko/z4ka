// expect: biome z4ka/domain-no-clock
export function today(): number {
  return new Date().getUTCDate();
}
