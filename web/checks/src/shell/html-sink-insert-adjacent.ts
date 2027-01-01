// expect: biome z4ka/no-html-sink
export function show(el: Element, name: string): void {
  el.insertAdjacentHTML("beforeend", name);
}
