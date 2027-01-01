// expect: tsgo TS2322
// The view drawn on the page has the type generated from its markup
// (src/shell/markup.gen.ts, `go-task gen`): a flag of data-show is a boolean,
// not a string.
import type { MarkupView } from "../../../src/shell/markup.gen.ts";

export const hasTools: MarkupView["panel"]["hasTools"] = "yes";
