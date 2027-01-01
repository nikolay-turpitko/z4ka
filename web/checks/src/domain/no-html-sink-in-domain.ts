// expect: biome z4ka/no-html-sink
// The sink rule covers all of src/, including the domain.
export function render(target: { innerHTML: string }, text: string): void {
  target.innerHTML = text;
}
