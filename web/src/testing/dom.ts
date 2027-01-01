// Helpers for *.browser-test.ts. Fixtures are built with the DOM API, never by
// parsing HTML: the no-html-sink rule holds in tests too.

export type Child = Node | string;

// h builds an element; the children of a <template> go into its content.
export function h(tag: string, attrs: Readonly<Record<string, string>> = {}, ...children: Child[]) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    el.setAttribute(name, value);
  }
  const into = el instanceof HTMLTemplateElement ? el.content : el;
  into.append(...children);
  return el;
}

// tick lets queued tasks run (promise reactions, dialog close events).
export function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// until waits for a condition that a later task makes true (at most ~1 s).
export async function until(cond: () => boolean, what = "condition"): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (cond()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

// mutations counts DOM changes under root made by fn.
export function mutations(root: Node, fn: () => void): number {
  const observer = new MutationObserver(() => undefined);
  observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true });
  fn();
  const records = observer.takeRecords();
  observer.disconnect();
  return records.length;
}

export function throwsWith(fn: () => unknown, text: string): void {
  try {
    fn();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!message.includes(text)) {
      throw new Error(`expected an error with "${text}", got: ${message}`);
    }
    return;
  }
  throw new Error(`expected an error with "${text}"`);
}
