// What the page shows of its storage: the «Данные» part of the settings and
// the first move on the empty start.
import type { StorageGuard } from "./persist.ts";

// One line on the storage of four; «Стереть все данные» is always there.
export type SettingsView = {
  readonly isPersisted: boolean;
  readonly isNotPersisted: boolean;
  readonly isPersistUnknown: boolean;
  readonly isInApp: boolean;
};

export function settingsView(guard: StorageGuard): SettingsView {
  return {
    isPersisted: guard === "persisted",
    isNotPersisted: guard === "not-persisted",
    isPersistUnknown: guard === "unknown",
    isInApp: guard === "app",
  };
}

// The empty start offers its choice on a screen of its own, over the screen
// the address names; a journal with data never shows it and goes on to the
// panel. null: the page stays where it is.
export type StartMove = "open-start" | "to-panel" | null;

export function startMove(current: string, isEmpty: boolean): StartMove {
  if (isEmpty) {
    return current === "start" ? null : "open-start";
  }
  return current === "start" ? "to-panel" : null;
}
