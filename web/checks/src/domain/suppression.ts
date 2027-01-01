// expect: projcheck no-suppression
// Suppression comments are not allowed: fix the code or change the rule
// (with its negative example). README.md, "Как добавить правило".
// biome-ignore lint/suspicious/noExplicitAny: example
export type Loose = any;
