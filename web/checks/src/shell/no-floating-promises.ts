// expect: biome lint/nursery/noFloatingPromises
// A promise is awaited, returned, or handled; `void p` marks a deliberate
// fire-and-forget.
async function save(): Promise<void> {}

export function onClick(): void {
  save();
}
