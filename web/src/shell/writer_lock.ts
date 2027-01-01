// One writer: the first window of the app holds a Web Lock for as long as it
// lives; another window waits for it and shows «приложение открыто в другом
// окне» meanwhile. On Android a browser tab
// and the installed app may be open together, so even one master needs it.
//
// Web Locks need a secure context: over plain HTTP (a phone on the LAN during
// development) there are none, and the page goes on without the lock.

export const WRITER_LOCK = "z4ka-writer";

export type Locks = Pick<LockManager, "request">;

// Resolves when this window holds the lock; onWait runs once if it has to
// wait for another window first. The result releases the lock (tests; the
// page holds it until it is closed).
export async function holdWriterLock(
  locks: Locks | undefined,
  name: string,
  onWait: () => void,
): Promise<() => void> {
  if (locks === undefined) {
    return () => undefined;
  }
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const now = await new Promise<boolean>((resolve, reject) => {
    locks
      .request(name, { ifAvailable: true }, (lock) => {
        resolve(lock !== null);
        return lock === null ? undefined : held;
      })
      .catch(reject);
  });
  if (!now) {
    onWait();
    await new Promise<void>((resolve, reject) => {
      locks
        .request(name, () => {
          resolve();
          return held;
        })
        .catch(reject);
    });
  }
  return release;
}
