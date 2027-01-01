// The demonstration journal shows every state of a panel row.
import { parseJson } from "../domain/codec.ts";
import { decodeEvent } from "../domain/event_codec.ts";
import { ms, must, T0 } from "../domain/fixture_test.ts";
import { fold } from "../domain/fold.ts";
import { panelRows } from "../domain/panel.ts";
import { pendingReceipts } from "../domain/payment.ts";
import { assertEquals } from "../testing/assert.ts";
import { demoJournal } from "./demo.ts";

const NOW = ms(T0);

Deno.test("demoJournal: every status, a debtor, and lessons to mark held", () => {
  const rows = panelRows(fold(demoJournal(NOW)), NOW);
  assertEquals(
    rows.map((r) => r.status),
    ["overdue", "ended", "uncharged", "low", "low", "debt", "ok", "none", "none"],
  );
  assertEquals(
    rows.filter((r) => r.toHold !== null).length >= 2,
    true,
    "two rows can be marked held",
  );
  assertEquals(
    rows.filter((r) => r.next !== null).length >= 3,
    true,
    "three rows have a next lesson",
  );
});

Deno.test("demoJournal: a one-off lesson taken and paid, its receipt pending", () => {
  const s = fold(demoJournal(NOW));
  const pending = pendingReceipts(s);
  assertEquals(
    pending.map((p) => s.clients.get(p.client)?.alias),
    ["Смелый ёж"],
  );
  const block = [...s.blocks.values()].find((b) => b.client === pending[0]?.client);
  assertEquals([block?.purchased, block?.attended, block?.paid], [1, 1, 1]);
});

Deno.test("demoJournal: no payment of nothing", () => {
  for (const p of fold(demoJournal(NOW)).payments.values()) {
    assertEquals(p.total > 0, true);
  }
});

Deno.test("demoJournal: every event goes through JSON and back", () => {
  for (const e of demoJournal(NOW)) {
    const back = decodeEvent(must(parseJson(JSON.stringify(e))));
    assertEquals(back, { ok: true, value: e }, e.type);
  }
});

Deno.test("demoJournal: the same moment gives the same journal", () => {
  assertEquals(JSON.stringify(demoJournal(NOW)), JSON.stringify(demoJournal(NOW)));
});
