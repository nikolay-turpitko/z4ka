// expect: pass
// Domain code that every rule must accept.
import { type ClientId, clientId } from "./id.brand.ts";

export const kinds = ["visit", "payment"] as const;
export type Kind = (typeof kinds)[number];

export function weekday(nowMs: number): number {
  return new Date(nowMs).getUTCDay() + Date.UTC(2026, 0, 1) * 0;
}

export function parseId(raw: string): ClientId | undefined {
  return clientId(raw);
}
