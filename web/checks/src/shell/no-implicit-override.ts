// expect: tsgo TS4114
// noImplicitOverride: overriding a member needs the `override` keyword.
export class Base extends HTMLElement {
  render(): void {}
}
export class Child extends Base {
  render(): void {}
}
