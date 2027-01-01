// One base for everything: the
// master's clients and the made-up ones of the example live in the same
// journal (src/shell/journal_db.ts); the example's events carry a device of
// their own (src/shell/demo.ts), so they never take the numbers of the
// master's. «Стереть все данные» deletes the whole base, and the next start
// makes a new one with a new device.
import type { DeviceId } from "../domain/ids.brand.ts";
import type { JournalEvent, NonEmpty } from "../domain/journal.ts";
import { deleteJournal, type Journal, openJournal } from "./journal_db.ts";
import type { JournalStore } from "./store.ts";

// The name of the base in IndexedDB.
export const BASE = "z4ka";

// isEmpty: the journal is empty — the start offers the choice.
export type Base = { readonly journal: Journal; readonly isEmpty: boolean };

// onGone: another window erased (or upgraded) the base; this one is closed
// and the page starts again.
export async function openBase(
  name: string,
  newDeviceId: () => DeviceId,
  onGone?: () => void,
): Promise<Base> {
  const journal = await openJournal(
    name,
    onGone === undefined ? { newDeviceId } : { newDeviceId, onGone },
  );
  return { journal, isEmpty: (await journal.store.head(journal.device)).last === null };
}

// Writes the example into the base; the page then starts again with it.
export async function writeExample(
  store: JournalStore,
  seed: NonEmpty<JournalEvent>,
): Promise<void> {
  const written = await store.append(seed);
  // A known event: another entry at the same time (a double tap) wrote the
  // seed before this one — the example is there.
  if (!written.ok && written.error.kind !== "duplicate") {
    throw new Error(`writeExample: the seed clashes at ${written.error.id}`);
  }
}

// Closes the base's journal and deletes the whole base; the page then starts
// again. Another connection to it closes itself when asked (journal_db.ts),
// so the delete is not held up.
export async function eraseBase(name: string, journal: Journal): Promise<void> {
  journal.close();
  await deleteJournal(name);
}
