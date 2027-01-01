// expect: tsgo TS7030
// noImplicitReturns: every path of a function with a return value returns.
export function sign(n: number): string | undefined {
  if (n > 0) {
    return "+";
  }
}
