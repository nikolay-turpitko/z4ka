// expect: tsgo TS2740
// Every action the page names has a handler: the names are generated from
// the markup (src/shell/markup.gen.ts, `go-task gen`).
import type { Action } from "../../../src/bind/bind.ts";
import type { MarkupAction } from "../../../src/shell/markup.gen.ts";

export const actions: Readonly<Record<MarkupAction, Action>> = { back: () => undefined };
