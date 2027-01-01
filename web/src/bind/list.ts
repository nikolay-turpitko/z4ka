// The plan for updating a keyed list: which rows go, which are created, and
// which existing rows must move. Rows whose old positions form the longest
// increasing run stay where they are and everything else moves around them,
// so the fewest nodes are detached (a detached node loses focus).

import { fail, ok, type Result } from "./result.ts";

export type ListItem = {
  readonly key: string;
  readonly create: boolean;
  readonly move: boolean;
};

export type ListPlan = {
  readonly remove: readonly string[];
  readonly items: readonly ListItem[];
};

export function planList(current: readonly string[], next: readonly string[]): Result<ListPlan> {
  const seen = new Set<string>();
  for (const key of next) {
    if (seen.has(key)) {
      return fail(`list key "${key}" repeats`);
    }
    seen.add(key);
  }
  const oldIndex = new Map(current.map((key, i) => [key, i]));
  const kept = next.flatMap((key) => {
    const i = oldIndex.get(key);
    return i === undefined ? [] : [i];
  });
  const stay = longestIncreasing(kept);
  return ok({
    remove: current.filter((key) => !seen.has(key)),
    items: next.map((key) => {
      const i = oldIndex.get(key);
      return { key, create: i === undefined, move: i !== undefined && !stay.has(i) };
    }),
  });
}

// longestIncreasing returns the values of one longest increasing subsequence
// of xs, whose values are distinct (patience sorting with back links,
// O(n log n)).
function longestIncreasing(xs: readonly number[]): ReadonlySet<number> {
  const tails: number[] = []; // tails[l]: index in xs of the smallest tail of a run of length l+1
  const prev: number[] = []; // prev[i]: index in xs of the element before xs[i] in its run
  for (const [i, x] of xs.entries()) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((xs[tails[mid] ?? 0] ?? 0) < x) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    prev[i] = lo > 0 ? (tails[lo - 1] ?? -1) : -1;
    tails[lo] = i;
  }
  const out = new Set<number>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = prev[i] ?? -1) {
    out.add(xs[i] ?? 0);
  }
  return out;
}
