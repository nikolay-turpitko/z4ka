// expect: tsgo TS2584
// Domain without DOM (tsconfig.domain.json has no "DOM" lib): the domain does
// not reach browser APIs.
export function title(): string {
  return document.title;
}
