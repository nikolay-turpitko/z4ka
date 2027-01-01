// expect: biome z4ka/no-html-sink
export function show(name: string): void {
  document.write(name);
}
