// Manual check for Safari (and any browser): does a list row that moves keep
// focus and the selection in its field? bind puts focus back when the browser
// drops it, but no longer restores the selection, because Chromium keeps it.
// Page: bench/bind-focus.html; steps in README, «Замер bind». The check runs
// in the tap handler, so focus() counts as the user's (iOS shows the keyboard).

import { connect } from "../bind/bind.ts";

type Row = { readonly id: string; readonly name: string };
const rows: Row[] = ["Анна", "Борис", "Вера", "Глеб", "Дарья"].map((name, i) => ({
  id: `c${i}`,
  name: `${name} Иванова`,
}));
// Row c3 moves to the top: the others form the longest kept run and stay.
const moved = [rows[3], rows[0], rows[1], rows[2], rows[4]].filter((r) => r !== undefined);

function byId<T extends Element>(id: string, type: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) {
    throw new Error(`no #${id}`);
  }
  return el;
}

const raw = byId("raw", HTMLUListElement);
const bound = byId("bound", HTMLUListElement);
const out = byId("out", HTMLPreElement);
const ui = connect(byId("stage", HTMLElement), { catalog: new Map() });

function reset(): void {
  raw.replaceChildren(
    ...rows.map((r) => {
      const li = document.createElement("li");
      li.className = "row";
      const input = document.createElement("input");
      input.value = r.name;
      li.append(input);
      return li;
    }),
  );
  ui.render({ rows });
}

type State = { focus: boolean; selection: string };

function state(input: HTMLInputElement): State {
  return {
    focus: document.activeElement === input,
    selection: `${input.selectionStart ?? "?"}–${input.selectionEnd ?? "?"}`,
  };
}

function select(input: HTMLInputElement | null | undefined): HTMLInputElement {
  if (!(input instanceof HTMLInputElement)) {
    throw new Error("no input");
  }
  input.focus();
  input.setSelectionRange(2, 5);
  return input;
}

function check(): void {
  reset();
  const r = select(raw.children[3]?.querySelector("input"));
  const rawBefore = state(r);
  const li = r.parentElement;
  if (li !== null) {
    raw.insertBefore(li, raw.firstElementChild);
  }
  const rawAfter = state(r);

  const b = select(bound.querySelectorAll("input")[3]);
  const boundBefore = state(b);
  ui.render({ rows: moved });
  const boundAfter = state(b);
  const movedOk = bound.querySelector("li input") === b;

  setTimeout(() => {
    const result = {
      ua: navigator.userAgent,
      raw: { before: rawBefore, after: rawAfter },
      bind: { before: boundBefore, after: boundAfter, later: state(b), rowMoved: movedOk },
    };
    document.title = `done ${JSON.stringify(result)}`;
    out.textContent = JSON.stringify(result, null, 1);
    // Recorded: let the keyboard go, so the result is not covered.
    b.blur();
  }, 300);
}

reset();
byId("go", HTMLButtonElement).addEventListener("click", check);
// #auto: run without a tap, for a driven browser (headless, adb).
if (location.hash === "#auto") {
  check();
}
