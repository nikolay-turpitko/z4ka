// expect: tsgo TS1294
// erasableSyntaxOnly: constructor parameter properties emit assignments.
export class Box extends HTMLElement {
  constructor(private readonly size: number) {
    super();
  }
  get area(): number {
    return this.size * this.size;
  }
}
