// One write at a time. Each writer reads the journal, numbers its events from
// it (src/shell/envelope.ts) and appends them; two writers at once would read
// the same journal and take the same number, and the store refuses the second
// (src/shell/store.ts, "seq"). So every read-and-append of the page goes
// through one queue: the next starts when the one before has finished, well or
// not.

export type Serial = <T>(write: () => Promise<T>) => Promise<T>;

export function serial(): Serial {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(write: () => Promise<T>): Promise<T> => {
    const run = tail.then(write);
    tail = run.catch(() => undefined);
    return run;
  };
}
