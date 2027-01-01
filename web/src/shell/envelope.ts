// The envelopes of new events: the device numbers its own events only, and
// the hybrid clock counts from the journal, not from the phone's clock.
import { hlcNext } from "../domain/hlc.ts";
import type { DeviceId, EventId } from "../domain/ids.brand.ts";
import type { Envelope } from "../domain/journal.ts";
import type { Time } from "../domain/time.brand.ts";
import type { Head } from "./store.ts";

export type EnvelopeDeps = {
  readonly device: DeviceId;
  readonly newEventId: () => EventId;
};

// For events written together: each call gives the next envelope, its number
// and clock one past the previous, so the batch keeps its order. `head` is
// the journal before the batch (JournalStore.head).
export function newEnvelopes(head: Head, now: Time, deps: EnvelopeDeps): () => Envelope {
  let last = head.last;
  let seq = head.seq;
  return () => {
    const at = hlcNext(last, now);
    if (!at.ok) {
      throw new Error(
        `newEnvelopes: the clock cannot take ${now}: the phone clock is before 1970 or after 2248, or the journal is at its limit`,
      );
    }
    if (!Number.isSafeInteger(seq)) {
      throw new Error("newEnvelopes: this device has used its last event number");
    }
    last = at.value;
    const envelope: Envelope = {
      id: deps.newEventId(),
      dev: deps.device,
      seq,
      at: at.value,
      actor: "master",
      src: "tap",
    };
    seq += 1;
    return envelope;
  };
}

// The envelope of an event written alone.
export function newEnvelope(head: Head, now: Time, deps: EnvelopeDeps): Envelope {
  return newEnvelopes(head, now, deps)();
}
