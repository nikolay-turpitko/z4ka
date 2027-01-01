// expect: biome lint/nursery/noMisusedPromises
// A promise in a condition is always truthy: the check never runs.
async function ready(): Promise<boolean> {
  return true;
}

export async function go(): Promise<number> {
  if (ready()) {
    return 1;
  }
  return 0;
}
