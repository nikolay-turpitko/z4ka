// data-value fills a form field from the view, one way (README, rule 4). The
// field is the master's once they change it: bind remembers what it wrote and
// writes again only while the field still shows exactly that. A field in focus
// is left alone too, so the caret and the selection never jump.

// FieldValue: a text field's value or a checkbox's checked state.
export type FieldValue = string | boolean;

// shouldWrite: whether a render may put the view value into the field.
// written is what bind last put there (undefined before the first write),
// current is what the field shows now.
export function shouldWrite(
  written: FieldValue | undefined,
  current: FieldValue,
  focused: boolean,
): boolean {
  return !focused && (written === undefined || written === current);
}
