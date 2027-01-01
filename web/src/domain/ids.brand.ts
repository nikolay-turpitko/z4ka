// Branded ids: one type per entity, so a ClientId cannot be passed where a
// BlockId is expected. Values are created only by the constructors below,
// which check the canonical UUID text. `as` is allowed here and nowhere else
// in src/domain/ (biome.json, rule z4ka/domain-no-as).
import { err, ok, type Result } from "./result.ts";

export type IdError = { readonly kind: "format" } | { readonly kind: "nil" };

export type WorkspaceId = string & { readonly __brand: "WorkspaceId" };
export type ClientId = string & { readonly __brand: "ClientId" };
export type ServiceId = string & { readonly __brand: "ServiceId" };
export type PlaceId = string & { readonly __brand: "PlaceId" };
export type SeriesId = string & { readonly __brand: "SeriesId" };
export type LessonId = string & { readonly __brand: "LessonId" };
export type BlockId = string & { readonly __brand: "BlockId" };
export type PaymentId = string & { readonly __brand: "PaymentId" };
export type EventId = string & { readonly __brand: "EventId" };
export type DeviceId = string & { readonly __brand: "DeviceId" };

const FORMAT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const NIL = "00000000-0000-0000-0000-000000000000";

// The shared format check. Only the lowercase canonical form is accepted;
// uppercase, braces, a urn: prefix and surrounding spaces are not repaired.
export function parseId(raw: string): Result<string, IdError> {
  if (raw === NIL) {
    return err({ kind: "nil" });
  }
  return FORMAT.test(raw) ? ok(raw) : err({ kind: "format" });
}

export function workspaceId(raw: string): Result<WorkspaceId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as WorkspaceId) : parsed;
}

export function clientId(raw: string): Result<ClientId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as ClientId) : parsed;
}

export function serviceId(raw: string): Result<ServiceId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as ServiceId) : parsed;
}

export function placeId(raw: string): Result<PlaceId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as PlaceId) : parsed;
}

export function seriesId(raw: string): Result<SeriesId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as SeriesId) : parsed;
}

export function lessonId(raw: string): Result<LessonId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as LessonId) : parsed;
}

export function blockId(raw: string): Result<BlockId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as BlockId) : parsed;
}

export function paymentId(raw: string): Result<PaymentId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as PaymentId) : parsed;
}

export function eventId(raw: string): Result<EventId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as EventId) : parsed;
}

export function deviceId(raw: string): Result<DeviceId, IdError> {
  const parsed = parseId(raw);
  return parsed.ok ? ok(parsed.value as DeviceId) : parsed;
}
