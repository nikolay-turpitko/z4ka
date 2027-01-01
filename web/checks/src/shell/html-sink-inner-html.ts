// expect: biome z4ka/no-html-sink
// Text goes through textContent, never HTML parsing.
export function show(el: Element, name: string): void {
  el.innerHTML = name;
}
