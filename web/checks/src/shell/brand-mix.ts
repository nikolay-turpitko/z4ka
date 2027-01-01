// expect: tsgo TS2322
// Branded ids do not mix: a ClientId is not a BlockId, though both are UUID
// strings. Imports the real module, so a brand that loses its tag turns this red.
import type { BlockId, ClientId } from "../../../src/domain/ids.brand.ts";

export function mix(client: ClientId): BlockId {
  return client;
}
