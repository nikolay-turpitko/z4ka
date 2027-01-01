// expect: biome lint/nursery/noFloatingPromises
// Same rule across modules (Biome's type inference follows the import).
import { load } from "./helper-async.ts";

export function onOpen(): void {
  load();
}
