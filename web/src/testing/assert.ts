// Assertions for *_test.ts. Own code instead of a package: tests run with no
// network and no dependencies. Compares plain data only (primitives incl.
// bigint, arrays, plain objects); anything else throws, so a test never passes
// by comparing what it cannot see.

export function assert(condition: boolean, message = "assertion failed"): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

export function assertEquals(actual: unknown, expected: unknown, message = "not equal"): void {
  if (!equal(actual, expected)) {
    throw new Error(`${message}\n  expected: ${show(expected)}\n  actual:   ${show(actual)}`);
  }
}

export function assertThrows(fn: () => unknown, message = "expected an exception"): void {
  try {
    fn();
  } catch {
    return;
  }
  throw new Error(message);
}

function equal(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) {
    return true;
  }
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    const xs: readonly unknown[] = a;
    const ys: readonly unknown[] = b;
    return xs.every((x, i) => equal(x, ys[i]));
  }
  if (!isPlain(a) || !isPlain(b)) {
    throw new Error(`assertEquals compares plain data only, got ${show(a)} and ${show(b)}`);
  }
  const keys = Object.keys(a).sort();
  if (!equal(keys, Object.keys(b).sort())) {
    return false;
  }
  return keys.every((k) => equal(Reflect.get(a, k), Reflect.get(b, k)));
}

function isPlain(x: object): boolean {
  const proto: unknown = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

function show(x: unknown): string {
  try {
    return (
      JSON.stringify(x, (_k, v: unknown) => (typeof v === "bigint" ? `${v}n` : v)) ?? String(x)
    );
  } catch {
    return String(x);
  }
}
