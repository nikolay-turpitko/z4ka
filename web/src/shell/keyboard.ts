// The bottom bar steps aside while the on-screen keyboard is open:
// in the Android shell the window shrinks and the bar stands
// right above the keys, where a missed tap leaves the form and drops what was
// typed; and it takes room the form needs.
//
// No browser tells whether its keyboard is open. The sign here: a text field
// has the focus and the visible viewport is lower than the tallest one seen at
// this width (a turn of the phone changes the width) by more than a strip of
// browser chrome. A floating keyboard shrinks nothing and leaves the bar; a
// keyboard closed by the system back, with the field still focused, brings it
// back. The body gets the class "keyboard" (static/app.css).

// Lower than this, the viewport is taken by a keyboard: the address bar of a
// mobile browser takes about 56 px, a keyboard 200 px and more.
const KEYBOARD_MIN = 150;

// What a text field opens the keyboard for: textarea and these inputs.
const TEXT_TYPES = new Set(["text", "search", "number", "email", "tel", "url", "password"]);

// The visible viewport: window.visualViewport, or a stand-in in tests.
export type Viewport = EventTarget & { readonly width: number; readonly height: number };

function isTextField(el: Element | null): boolean {
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled;
  }
  return el instanceof HTMLInputElement && TEXT_TYPES.has(el.type) && !el.readOnly && !el.disabled;
}

export function keyboardWatch(
  doc: Document,
  viewport: Viewport,
): { readonly disconnect: () => void } {
  // The tallest viewport seen, by width.
  const tallest = new Map<number, number>();
  const update = (): void => {
    const { width, height } = viewport;
    const top = Math.max(tallest.get(width) ?? 0, height);
    tallest.set(width, top);
    const open = isTextField(doc.activeElement) && height < top - KEYBOARD_MIN;
    doc.body.classList.toggle("keyboard", open);
  };

  const controller = new AbortController();
  const { signal } = controller;
  viewport.addEventListener("resize", update, { signal });
  // focusout: the focus is still on the field; the next task sees where it went.
  doc.addEventListener("focusin", update, { signal });
  doc.addEventListener("focusout", () => setTimeout(update), { signal });
  update();

  return {
    disconnect: () => {
      controller.abort();
      doc.body.classList.remove("keyboard");
    },
  };
}
