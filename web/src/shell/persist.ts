// Protection from eviction: persist() at every start, because WebKit drops
// the mark when the site leaves its exceptions.
// The result is shown in the settings. Without the Storage API
// (plain HTTP during development) or when it fails, the state is unknown;
// the start goes on either way. In the Android shell the data sits in the
// app's own storage, which the browser's eviction does not reach (persist()
// answers false there): "app", not asked.

export type StorageGuard = "persisted" | "not-persisted" | "unknown" | "app";

export type PersistApi = Pick<StorageManager, "persisted" | "persist">;

export async function protectStorage(
  storage: PersistApi | undefined,
  inShell = false,
): Promise<StorageGuard> {
  if (inShell) {
    return "app";
  }
  if (storage === undefined) {
    return "unknown";
  }
  try {
    if (await storage.persisted()) {
      return "persisted";
    }
    return (await storage.persist()) ? "persisted" : "not-persisted";
  } catch {
    return "unknown";
  }
}
