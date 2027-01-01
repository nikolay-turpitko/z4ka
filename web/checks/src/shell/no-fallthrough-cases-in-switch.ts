// expect: tsgo TS7029
// noFallthroughCasesInSwitch: a non-empty case ends with break/return/throw.
export function label(n: number): string {
  let s = "";
  switch (n) {
    case 1:
      s = "one";
    case 2:
      s += "two";
      break;
  }
  return s;
}
