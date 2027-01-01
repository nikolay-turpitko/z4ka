// expect: tsgo TS2322
// The envelope's `dev` is a checked DeviceId, not any string.
import type { DeviceId } from "../../../src/domain/ids.brand.ts";

export function mix(label: string): DeviceId {
  return label;
}
