// expect: tsgo TS2375
// exactOptionalPropertyTypes: "absent" and "present but undefined" differ.
type Note = { text?: string };
export const note: Note = { text: undefined };
