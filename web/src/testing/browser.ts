// Test registry for *.browser-test.ts: they run in a real Chromium (headless
// shell), driven by cmd/browsertest, not in Deno. Each test gets a fresh,
// empty <main> as its root. The result goes into a data attribute of <html>,
// where the runner reads it; nothing is put on window.

export type BrowserTest = (root: HTMLElement) => void | Promise<void>;

type Result = { readonly name: string; readonly ok: boolean; readonly error: string };

const tests: { readonly name: string; readonly fn: BrowserTest }[] = [];

export function test(name: string, fn: BrowserTest): void {
  tests.push({ name, fn });
}

export async function run(): Promise<void> {
  const results: Result[] = [];
  for (const t of tests) {
    const root = document.createElement("main");
    document.body.replaceChildren(root);
    try {
      await t.fn(root);
      results.push({ name: t.name, ok: true, error: "" });
    } catch (e) {
      results.push({
        name: t.name,
        ok: false,
        error: e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e),
      });
    }
  }
  document.documentElement.dataset["testResults"] = JSON.stringify(results);
}
