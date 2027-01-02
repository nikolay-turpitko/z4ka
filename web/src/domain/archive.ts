// The archive of clients, provisional («пока так»): a client put there leaves
// the panel, the search and the lists of the forms, and its lessons to come
// leave the schedule. Nothing is voided: the client, its debt, its receipts
// and its history stay, and a client taken back has its lessons again.
import type { ClientState } from "./fold.ts";
import type { Time } from "./time.brand.ts";

export function isArchived(client: ClientState): boolean {
  return client.status === "archived";
}

// A lesson the archive of its client takes off the schedule: one not started
// yet, held or not, as the start alone parts the lessons of the card.
export function isTakenOff(client: ClientState, startsAt: Time, now: Time): boolean {
  return isArchived(client) && startsAt > now;
}
