// The app page's markup (static/index.html) for browser tests: a test binds
// the real markup, so it fails when the page and the code drift apart.
import page from "../../static/index.html" with { type: "text" };

// The whole page as its own document: to look at, not to show.
export function pageDocument(): Document {
  return new DOMParser().parseFromString(page, "text/html");
}

// A copy of the page element with this id, owned by the test document.
export function pageElement(id: string): HTMLElement {
  const el = pageDocument().getElementById(id);
  if (el === null) {
    throw new Error(`static/index.html has no #${id}`);
  }
  return document.importNode(el, true);
}
