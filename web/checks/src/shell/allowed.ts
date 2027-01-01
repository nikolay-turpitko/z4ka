// expect: pass
// Shell code that every rule must accept: classes for custom elements,
// textContent, `as` outside the domain, handled promises, the clock.
import { one } from "./helper-types.ts";

export class Counter extends HTMLElement {
  connectedCallback(): void {
    const input = this.querySelector("input");
    if (input instanceof HTMLInputElement) {
      input.value = String(one);
    }
    this.textContent = new Date(Date.now()).toISOString();
  }
}

async function tick(): Promise<void> {}

export function start(): void {
  void tick();
  tick().catch(() => undefined);
}
