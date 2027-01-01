// expect: tsgo TS2748
// isolatedModules: every file compiles on its own (esbuild and Deno compile
// file by file), so an ambient const enum from elsewhere cannot be inlined.
// verbatimModuleSyntax implies the same checks (the message names it), so this
// example cannot tell the two flags apart; negcheck also asserts the flag set
// in the effective config (tsgo --showConfig).
declare const enum Mode {
  A = 1,
}
export const mode = Mode.A;
