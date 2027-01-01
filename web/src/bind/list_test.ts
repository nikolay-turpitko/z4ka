import { assertEquals } from "../testing/assert.ts";
import { type ListPlan, planList } from "./list.ts";

function plan(current: readonly string[], next: readonly string[]): ListPlan {
  const r = planList(current, next);
  if (!r.ok) {
    throw new Error(r.error);
  }
  return r.value;
}

const moved = (p: ListPlan) => p.items.filter((i) => i.move).map((i) => i.key);
const created = (p: ListPlan) => p.items.filter((i) => i.create).map((i) => i.key);

// apply replays a plan the way the DOM side does: remove, then walk the new
// order from the end, inserting created and moved rows before the row after them.
function apply(current: readonly string[], p: ListPlan): string[] {
  const rows = current.filter((k) => !p.remove.includes(k));
  let ref: string | null = null;
  for (const item of [...p.items].reverse()) {
    if (item.create || item.move) {
      const at = rows.indexOf(item.key);
      if (at >= 0) {
        rows.splice(at, 1);
      }
      rows.splice(ref === null ? rows.length : rows.indexOf(ref), 0, item.key);
    }
    ref = item.key;
  }
  return rows;
}

Deno.test("planList: same order changes nothing", () => {
  const p = plan(["a", "b", "c"], ["a", "b", "c"]);
  assertEquals(p, {
    remove: [],
    items: [
      { key: "a", create: false, move: false },
      { key: "b", create: false, move: false },
      { key: "c", create: false, move: false },
    ],
  });
});

Deno.test("planList: empty lists", () => {
  assertEquals(plan([], []), { remove: [], items: [] });
  assertEquals(plan(["a"], []), { remove: ["a"], items: [] });
  assertEquals(created(plan([], ["a", "b"])), ["a", "b"]);
});

Deno.test("planList: new keys are created, old ones stay in place", () => {
  const p = plan(["b"], ["a", "b", "c"]);
  assertEquals(created(p), ["a", "c"]);
  assertEquals(moved(p), []);
  assertEquals(p.remove, []);
});

Deno.test("planList: gone keys are removed in their old order", () => {
  const p = plan(["a", "b", "c", "d"], ["d", "b"]);
  assertEquals(p.remove, ["a", "c"]);
  assertEquals(moved(p).length, 1);
});

Deno.test("planList: one row moved to the end is the only move", () => {
  assertEquals(moved(plan(["a", "b", "c", "d"], ["b", "c", "d", "a"])), ["a"]);
  assertEquals(moved(plan(["a", "b", "c", "d"], ["d", "a", "b", "c"])), ["d"]);
});

Deno.test("planList: a swap moves one, a reversal all but one", () => {
  assertEquals(moved(plan(["a", "b", "c"], ["a", "c", "b"])).length, 1);
  assertEquals(moved(plan(["a", "b", "c", "d"], ["d", "c", "b", "a"])).length, 3);
});

Deno.test("planList: a repeated key in the new list is an error", () => {
  const r = planList([], ["a", "b", "a"]);
  assertEquals(r.ok, false);
  assertEquals(r.ok ? "" : r.error.includes('"a"'), true);
});

Deno.test("planList: replaying any plan gives the new order with the fewest moves", () => {
  let seed = 7;
  const rand = (n: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const pool = ["a", "b", "c", "d", "e", "f", "g", "h"];
  for (let round = 0; round < 500; round++) {
    const pick = () => pool.filter(() => rand(3) > 0).sort(() => rand(3) - 1);
    const current = pick();
    const next = pick();
    const p = plan(current, next);
    assertEquals(apply(current, p), next, `${current} -> ${next}`);
    const kept = next.filter((k) => current.includes(k));
    assertEquals(moved(p).length, kept.length - lisLength(kept.map((k) => current.indexOf(k))));
  }
});

// lisLength: the longest increasing subsequence, quadratic and obvious.
function lisLength(xs: readonly number[]): number {
  const best: number[] = [];
  for (const [i, x] of xs.entries()) {
    best[i] = 1;
    for (let j = 0; j < i; j++) {
      const bj = best[j] ?? 0;
      if ((xs[j] ?? 0) < x && bj + 1 > (best[i] ?? 0)) {
        best[i] = bj + 1;
      }
    }
  }
  return Math.max(0, ...best);
}
