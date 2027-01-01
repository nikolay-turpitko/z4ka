// bind: the markup declares in attributes what to show and which action to
// call; the code builds a view (plain immutable data) and calls render. The
// vocabulary and the rules are in README.md; the pure parts (names, view
// lookup, list plan) live in their own files and are tested in Deno, this
// file applies them to the DOM.

import { type ListPlan, planList } from "./list.ts";
import { type Path, parseAction, parseName, parsePath } from "./name.ts";
import type { Result } from "./result.ts";
import { type FieldValue, shouldWrite } from "./value.ts";
import { asAttr, asFlag, asKey, asList, asText, type Lookup, lookup } from "./view.ts";

export type Catalog = ReadonlyMap<string, string>;
export type Fields = Readonly<Record<string, string>>;
// FieldErrors: form field name → catalog key of the message.
export type FieldErrors = Readonly<Record<string, string>>;

export type ActionContext = {
  readonly args: Fields;
  readonly key: string | undefined;
  readonly event: Event;
  readonly element: Element;
};
export type Action = (ctx: ActionContext) => void | Promise<void>;
// A submit handler answers with field errors, or with nothing when all is well.
export type Submit = (
  fields: Fields,
  ctx: ActionContext,
) => FieldErrors | undefined | Promise<FieldErrors | undefined>;

export type Options = {
  readonly catalog: Catalog;
  readonly actions?: Readonly<Record<string, Action>>;
  readonly submits?: Readonly<Record<string, Submit>>;
  // Where failed actions and submits go; by default the page's error handler.
  readonly onError?: (error: unknown) => void;
};

export type Binding = {
  render(view: unknown): void;
  // reset: the fields under el (el included) take the view value at the next
  // render again, even if the master changed them or one is in focus; their
  // errors go at once.
  reset(el: Element): void;
  disconnect(): void;
};

// BindError: the markup and the code disagree (a broken attribute, an unknown
// action, a view field of the wrong type). A program error, not a user one.
export class BindError extends Error {
  override name = "BindError";
}

type Directive =
  | { readonly kind: "t"; readonly src: string; readonly key: string }
  | { readonly kind: "tAttr"; readonly src: string; readonly attr: string; readonly key: string }
  | { readonly kind: "field"; readonly src: string; readonly path: Path }
  | { readonly kind: "show"; readonly src: string; readonly path: Path; readonly when: boolean }
  | { readonly kind: "attr"; readonly src: string; readonly attr: string; readonly path: Path }
  | { readonly kind: "class"; readonly src: string; readonly name: string; readonly path: Path }
  | { readonly kind: "value"; readonly src: string; readonly path: Path };

type List = {
  readonly src: string;
  readonly path: Path;
  readonly key: Path;
  readonly row: Element;
};

type Compiled = {
  readonly directives: readonly Directive[];
  readonly list: List | undefined;
  readonly cloak: boolean;
  readonly action: { readonly event: string; readonly name: string } | undefined;
  readonly submit: string | undefined;
  readonly confirm: string | undefined;
  readonly args: Fields;
};

const attrName = /^[a-z][a-z0-9-]*$/;
const className = /^[a-z0-9_-]+$/;

export function connect(root: HTMLElement, options: Options): Binding {
  const { catalog } = options;
  const actions = options.actions ?? {};
  const submits = options.submits ?? {};
  const onError = options.onError ?? ((e: unknown) => reportError(e));
  const compiled = new WeakMap<Element, Compiled>();
  const rowKeys = new WeakMap<Element, string>();
  const busy = new WeakSet<HTMLFormElement>();
  const customErrors = new WeakSet<Element>();
  // What data-value last put into each field (README: the master's edit wins).
  const written = new WeakMap<Element, FieldValue>();
  // Fields the code reset: the next render writes them, focus or not.
  const forced = new WeakSet<Element>();

  function compiledOf(el: Element): Compiled {
    let c = compiled.get(el);
    if (c === undefined) {
      c = compile(el, actions, submits);
      compiled.set(el, c);
    }
    return c;
  }

  // Connect: every element, template contents included, is compiled now, so a
  // broken attribute fails here and not at the first render that reaches it.
  const events = new Set<string>();
  let confirms = false;
  const walk = (el: Element): void => {
    const c = compiledOf(el);
    if (c.action !== undefined) {
      events.add(c.action.event);
    }
    confirms ||= c.confirm !== undefined;
    const children = el instanceof HTMLTemplateElement ? el.content.children : el.children;
    for (const child of children) {
      walk(child);
    }
  };
  walk(root);
  const dialog = root.querySelector("dialog[data-confirm-dialog]");
  const dialogText = dialog?.querySelector("[data-confirm-text]") ?? null;
  if (confirms && (!(dialog instanceof HTMLDialogElement) || dialogText === null)) {
    throw new BindError(
      "data-confirm needs a <dialog data-confirm-dialog> with a [data-confirm-text] element in the root",
    );
  }

  const text = (key: string, missing: string[]): string | undefined => {
    const t = catalog.get(key);
    if (t === undefined) {
      missing.push(key);
    }
    return t;
  };

  function renderTree(el: Element, scope: unknown): void {
    const c = compiledOf(el);
    const missing: string[] = [];
    for (const d of c.directives) {
      apply(el, d, scope, missing);
    }
    setAttr(el, "data-missing", missing.length > 0 ? missing.join(" ") : null);
    if (c.cloak) {
      setAttr(el, "data-cloak", null);
    }
    if (c.list !== undefined) {
      renderList(el, c.list, scope);
    }
    // In a list: what stands beside the template; the rows are drawn already,
    // each in its own item.
    for (const child of [...el.children]) {
      if (!(child instanceof HTMLTemplateElement || rowKeys.has(child))) {
        renderTree(child, scope);
      }
    }
  }

  function apply(el: Element, d: Directive, scope: unknown, missing: string[]): void {
    switch (d.kind) {
      case "t": {
        const t = text(d.key, missing);
        if (t !== undefined) {
          setText(el, t);
        }
        return;
      }
      case "tAttr": {
        const t = text(d.key, missing);
        if (t !== undefined) {
          setAttr(el, d.attr, t);
        }
        return;
      }
      case "field":
        setText(el, need(asText(present(scope, d.path, el, d.src)), el, d.src));
        return;
      case "show": {
        const on = need(asFlag(present(scope, d.path, el, d.src)), el, d.src);
        setAttr(el, "hidden", on === d.when ? null : "");
        return;
      }
      case "attr":
        setAttr(el, d.attr, need(asAttr(need(lookup(scope, d.path), el, d.src)), el, d.src));
        return;
      case "class": {
        const on = need(asFlag(present(scope, d.path, el, d.src)), el, d.src);
        el.classList.toggle(d.name, on);
        return;
      }
      case "value":
        setValue(el, present(scope, d.path, el, d.src), d.src);
        return;
    }
  }

  function setValue(el: Element, value: unknown, src: string): void {
    const force = forced.delete(el);
    if (force) {
      written.delete(el);
    }
    const focused = !force && el === document.activeElement;
    if (el instanceof HTMLInputElement && el.type === "checkbox") {
      const next = need(asFlag(value), el, src);
      if (shouldWrite(written.get(el), el.checked, focused)) {
        el.checked = next;
        written.set(el, next);
      }
      return;
    }
    if (
      !(
        el instanceof HTMLInputElement ||
        el instanceof HTMLTextAreaElement ||
        el instanceof HTMLSelectElement
      )
    ) {
      return; // checked at connect: valueField
    }
    const next = need(asText(value), el, src);
    if (!shouldWrite(written.get(el), el.value, focused)) {
      return;
    }
    el.value = next;
    // The browser sanitizes: a number field drops "много", a select has no
    // such option. Reading back keeps the master's edits detectable.
    if (el.value !== next) {
      throw new BindError(`${describe(el)} ${src}: the field does not take "${next}"`);
    }
    written.set(el, next);
  }

  function renderList(el: Element, list: List, scope: unknown): void {
    const items = need(asList(present(scope, list.path, el, list.src)), el, list.src);
    const keys = items.map((item) =>
      need(asKey(present(item, list.key, el, list.src)), el, list.src),
    );
    const rows = new Map<string, Element>();
    for (const child of el.children) {
      const key = rowKeys.get(child);
      if (key !== undefined) {
        rows.set(key, child);
      }
    }
    const plan: ListPlan = need(planList([...rows.keys()], keys), el, list.src);

    // A moved node is detached for a moment and loses focus; put it back.
    const active = document.activeElement;
    const focused = active instanceof HTMLElement && el.contains(active) ? active : null;

    for (const key of plan.remove) {
      rows.get(key)?.remove();
    }
    const ordered: Element[] = [];
    let ref: Element | null = null;
    for (const item of [...plan.items].reverse()) {
      let row = rows.get(item.key);
      if (row === undefined) {
        row = document.importNode(list.row, true);
        rowKeys.set(row, item.key);
      }
      if (item.create || item.move) {
        el.insertBefore(row, ref);
      }
      ordered.push(row);
      ref = row;
    }
    ordered.reverse();

    if (focused?.isConnected && document.activeElement !== focused) {
      focused.focus({ preventScroll: true });
    }
    for (const [i, row] of ordered.entries()) {
      renderTree(row, items[i]);
    }
  }

  function rowKeyOf(el: Element): string | undefined {
    for (let n: Element | null = el; n !== null && n !== root; n = n.parentElement) {
      const key = rowKeys.get(n);
      if (key !== undefined) {
        return key;
      }
    }
    return undefined;
  }

  // Answers the last question shown (again, harmlessly, once answered).
  let settle: (() => void) | undefined;

  function confirm(key: string): Promise<boolean> {
    if (!(dialog instanceof HTMLDialogElement) || dialogText === null || dialog.open) {
      return Promise.resolve(false);
    }
    // A close event is a task of its own and may come after the dialog opened
    // again: the last question is answered now, from the returnValue its
    // closing left, and its listener goes before it can answer this one.
    settle?.();
    const missing: string[] = [];
    setText(dialogText, text(key, missing) ?? "");
    setAttr(dialogText, "data-missing", missing.length > 0 ? missing.join(" ") : null);
    dialog.returnValue = "";
    dialog.showModal();
    return new Promise((resolve) => {
      const done = (): void => {
        dialog.removeEventListener("close", onClose);
        resolve(dialog.returnValue === "ok");
      };
      const onClose = (): void => {
        if (!dialog.open) {
          done();
        }
      };
      settle = done;
      dialog.addEventListener("close", onClose);
    });
  }

  const run = (task: () => Promise<void>): void => {
    task().catch(onError);
  };

  // Actions: one listener per event type on the root, in the capture phase so
  // events that do not bubble (focus, blur) are delegated too.
  const controller = new AbortController();
  const { signal } = controller;
  const onAction = (event: Event): void => {
    const target = event.target;
    if (!(target instanceof Element) || !root.contains(target)) {
      return;
    }
    for (let n: Element | null = target; n !== null; n = n === root ? null : n.parentElement) {
      const c = compiledOf(n);
      if (c.action === undefined || c.action.event !== event.type) {
        continue;
      }
      const fn = actions[c.action.name];
      if (fn === undefined) {
        return;
      }
      const ctx: ActionContext = { args: c.args, key: rowKeyOf(n), event, element: n };
      const { confirm: key } = c;
      run(async () => {
        if (key !== undefined && !(await confirm(key))) {
          return;
        }
        await fn(ctx);
      });
      return;
    }
  };
  for (const type of events) {
    root.addEventListener(type, onAction, { capture: true, signal });
  }

  const onSubmit = (event: Event): void => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !root.contains(form)) {
      return;
    }
    const c = compiledOf(form);
    const fn = c.submit === undefined ? undefined : submits[c.submit];
    if (fn === undefined) {
      return;
    }
    event.preventDefault();
    if (busy.has(form)) {
      return;
    }
    const submitter = event instanceof SubmitEvent ? event.submitter : null;
    const ctx: ActionContext = { args: c.args, key: rowKeyOf(form), event, element: form };
    const { confirm: key } = c;
    run(async () => {
      if (key !== undefined && !(await confirm(key))) {
        return;
      }
      const fields = fieldsOf(form, submitter);
      const buttons = [...form.elements].filter(
        (b): b is HTMLButtonElement | HTMLInputElement =>
          (b instanceof HTMLButtonElement || b instanceof HTMLInputElement) &&
          b.type === "submit" &&
          !b.disabled,
      );
      busy.add(form);
      form.setAttribute("aria-busy", "true");
      for (const b of buttons) {
        b.disabled = true;
      }
      let errors: FieldErrors | undefined;
      try {
        errors = await fn(fields, ctx);
      } finally {
        for (const b of buttons) {
          b.disabled = false;
        }
        form.removeAttribute("aria-busy");
        busy.delete(form);
      }
      if (errors !== undefined) {
        showErrors(form, errors);
      }
    });
  };
  root.addEventListener("submit", onSubmit, { capture: true, signal });

  function showErrors(form: HTMLFormElement, errors: FieldErrors): void {
    const controls = Object.entries(errors).map(([name, key]) => {
      const el = form.elements.namedItem(name);
      if (
        !(
          el instanceof HTMLInputElement ||
          el instanceof HTMLSelectElement ||
          el instanceof HTMLTextAreaElement
        )
      ) {
        throw new BindError(`${describe(form)}: an error for "${name}", which is no single field`);
      }
      return { el, message: catalog.get(key) ?? key };
    });
    for (const { el, message } of controls) {
      el.setCustomValidity(message);
      customErrors.add(el);
    }
    form.reportValidity();
  }

  // A field's own error is cleared once the master edits it; otherwise the
  // browser would block every later submit of the form.
  function clearError(el: EventTarget | null): void {
    if (
      (el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement) &&
      customErrors.delete(el)
    ) {
      el.setCustomValidity("");
    }
  }
  const onEdit = (event: Event): void => clearError(event.target);
  root.addEventListener("input", onEdit, { capture: true, signal });
  // A form reset (form.reset(), a reset button) puts the markup defaults back
  // and takes the field errors away; the next render puts the view values in.
  root.addEventListener("reset", (event) => resetFields(event.target), { capture: true, signal });
  root.addEventListener("change", onEdit, { capture: true, signal });

  function resetFields(el: EventTarget | null): void {
    if (!(el instanceof Element)) {
      return;
    }
    for (const field of [el, ...el.querySelectorAll("[data-value]")]) {
      forced.add(field);
    }
    for (const field of [el, ...el.querySelectorAll("input, select, textarea")]) {
      clearError(field);
    }
  }

  return {
    render: (view) => renderTree(root, view),
    reset: resetFields,
    disconnect: () => controller.abort(),
  };
}

function compile(
  el: Element,
  actions: Readonly<Record<string, Action>>,
  submits: Readonly<Record<string, Submit>>,
): Compiled {
  const directives: Directive[] = [];
  const texts: string[] = [];
  const args: Record<string, string> = {};
  let list: List | undefined;
  let cloak = false;
  let action: Compiled["action"];
  let submit: string | undefined;
  let confirm: string | undefined;

  for (const { name, value } of [...el.attributes]) {
    if (!name.startsWith("data-")) {
      continue;
    }
    const src = `${name}="${value}"`;
    const path = () => need(parsePath(value), el, src);
    if (name === "data-t") {
      texts.push(name);
      directives.push({ kind: "t", src, key: path().join(".") });
    } else if (name.startsWith("data-t-")) {
      directives.push({ kind: "tAttr", src, attr: safeAttr(el, name, 7), key: path().join(".") });
    } else if (name === "data-field") {
      texts.push(name);
      directives.push({ kind: "field", src, path: path() });
    } else if (name === "data-show" || name === "data-hide") {
      directives.push({ kind: "show", src, path: path(), when: name === "data-show" });
    } else if (name.startsWith("data-attr-")) {
      directives.push({ kind: "attr", src, attr: safeAttr(el, name, 10), path: path() });
    } else if (name.startsWith("data-class-")) {
      const cls = name.slice(11);
      if (!className.test(cls)) {
        throw new BindError(`${describe(el)} ${src}: "${cls}" is not a class name`);
      }
      directives.push({ kind: "class", src, name: cls, path: path() });
    } else if (name === "data-list") {
      list = compileList(el, src, path());
    } else if (name === "data-key") {
      if (!(el instanceof HTMLTemplateElement && el.parentElement?.hasAttribute("data-list"))) {
        throw new BindError(
          `${describe(el)} ${src}: data-key belongs on the <template> of a data-list`,
        );
      }
      path();
    } else if (name === "data-action") {
      action = need(parseAction(value), el, src);
      if (!Object.hasOwn(actions, action.name)) {
        throw new BindError(`${describe(el)} ${src}: no action "${action.name}"`);
      }
    } else if (name.startsWith("data-arg-")) {
      args[name.slice(9)] = value;
    } else if (name === "data-submit") {
      if (!(el instanceof HTMLFormElement)) {
        throw new BindError(`${describe(el)} ${src}: data-submit belongs on a <form>`);
      }
      submit = need(parseName(value), el, src);
      if (!Object.hasOwn(submits, submit)) {
        throw new BindError(`${describe(el)} ${src}: no submit handler "${submit}"`);
      }
    } else if (name === "data-confirm") {
      confirm = path().join(".");
    } else if (name === "data-cloak") {
      cloak = true;
    } else if (name === "data-value") {
      valueField(el, src);
      directives.push({ kind: "value", src, path: path() });
    }
    // Any other data-* attribute belongs to the application (CSS hooks and
    // the like) and to the library's own markers (data-missing,
    // data-confirm-dialog, data-confirm-text).
  }

  if (texts.length > 1) {
    throw new BindError(`${describe(el)}: ${texts.join(" and ")} both set the text`);
  }
  if (texts.length === 1 && el.firstElementChild !== null) {
    throw new BindError(
      `${describe(el)}: ${texts.join("")} replaces the text, but the element has child elements`,
    );
  }
  if (confirm !== undefined && action === undefined && submit === undefined) {
    throw new BindError(`${describe(el)}: data-confirm needs data-action or data-submit`);
  }
  return { directives, list, cloak, action, submit, confirm, args };
}

function compileList(el: Element, src: string, path: Path): List {
  const templates = [...el.children].filter((c) => c instanceof HTMLTemplateElement);
  const [template] = templates;
  if (templates.length !== 1 || template === undefined) {
    throw new BindError(`${describe(el)} ${src}: data-list needs exactly one <template> child`);
  }
  const keyText = template.getAttribute("data-key");
  if (keyText === null) {
    throw new BindError(`${describe(el)} ${src}: the data-list <template> needs data-key`);
  }
  const row = template.content.firstElementChild;
  if (row === null || template.content.childElementCount !== 1) {
    throw new BindError(
      `${describe(el)} ${src}: the data-list <template> holds exactly one element`,
    );
  }
  return { src, path, key: need(parsePath(keyText), template, `data-key="${keyText}"`), row };
}

// valueField: data-value fills a field that holds one value: text, a number,
// a single choice or a checkbox. Radio buttons share their value with the
// group, files and multiple selects hold several, buttons are not fields.
function valueField(el: Element, src: string): void {
  if (
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLSelectElement && !el.multiple) ||
    (el instanceof HTMLInputElement && !noValue.has(el.type))
  ) {
    return;
  }
  throw new BindError(
    `${describe(el)} ${src}: data-value belongs on an input, a textarea or a single select`,
  );
}

const noValue = new Set(["radio", "file", "submit", "image", "reset", "button"]);

// safeAttr: the attribute an attribute directive sets. Event handlers and
// srcdoc would turn a view string into code or markup, so they are refused.
function safeAttr(el: Element, directive: string, prefix: number): string {
  const attr = directive.slice(prefix);
  if (!attrName.test(attr) || attr.startsWith("on") || attr === "srcdoc") {
    throw new BindError(`${describe(el)} ${directive}: "${attr}" cannot be set by bind`);
  }
  return attr;
}

function present(scope: unknown, path: Path, el: Element, src: string): unknown {
  const found: Lookup = need(lookup(scope, path), el, src);
  if (!found.present) {
    throw new BindError(`${describe(el)} ${src}: the view has no "${path.join(".")}"`);
  }
  return found.value;
}

function need<T>(r: Result<T>, el: Element, src: string): T {
  if (!r.ok) {
    throw new BindError(`${describe(el)} ${src}: ${r.error}`);
  }
  return r.value;
}

function setText(el: Element, text: string): void {
  if (el.textContent !== text) {
    el.textContent = text;
  }
}

function setAttr(el: Element, name: string, value: string | null): void {
  if (value === null) {
    el.removeAttribute(name);
  } else if (el.getAttribute(name) !== value) {
    el.setAttribute(name, value);
  }
}

function fieldsOf(form: HTMLFormElement, submitter: HTMLElement | null): Fields {
  const entries: [string, string][] = [];
  const seen = new Set<string>();
  for (const [name, value] of new FormData(form, submitter)) {
    if (typeof value !== "string") {
      throw new BindError(`${describe(form)}: field "${name}" is a file; bind passes strings only`);
    }
    if (seen.has(name)) {
      throw new BindError(
        `${describe(form)}: field "${name}" repeats; bind passes one value per name`,
      );
    }
    seen.add(name);
    entries.push([name, value]);
  }
  return Object.fromEntries(entries);
}

function describe(el: Element): string {
  return `bind: <${el.localName}${el.id === "" ? "" : `#${el.id}`}>`;
}
