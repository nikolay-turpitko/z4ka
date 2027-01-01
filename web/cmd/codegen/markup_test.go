package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var testCatalog = map[string]bool{"t.title": true, "t.label": true, "t.sure": true}

func gen(t *testing.T, body string) string {
	t.Helper()
	got, err := markupTypes([]byte("<!DOCTYPE html><html><body>"+body+"</body></html>"), "p.html", testCatalog)
	if err != nil {
		t.Fatal(err)
	}
	return string(got)
}

func genErr(t *testing.T, body string) error {
	t.Helper()
	got, err := markupTypes([]byte("<!DOCTYPE html><html><body>"+body+"</body></html>"), "p.html", testCatalog)
	if err == nil {
		t.Fatalf("no error, got\n%s", got)
	}
	return err
}

func TestMarkupEmptyPage(t *testing.T) {
	want := markupHeader("p.html") +
		"export type MarkupView = {};\n\n" +
		"export type MarkupAction = never;\n\n" +
		"export type MarkupSubmit = never;\n"
	if got := gen(t, `<p data-t="t.title"></p>`); got != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

// Every attribute of the vocabulary gives its field type (bind README,
// «Словарь»); fields are sorted, nested paths become nested objects.
func TestMarkupViewTypes(t *testing.T) {
	got := gen(t, `
<section data-show="screen.isOpen">
  <h1 data-field="screen.title"></h1>
  <p data-hide="screen.isEmpty" data-class-small="screen.isSmall"></p>
  <details data-attr-open="screen.open"></details>
  <input name="a" data-value="screen.form.alias">
  <input type="checkbox" name="b" data-value="screen.form.agree">
  <input type="CheckBox" name="c" data-value="screen.form.other">
</section>`)
	want := markupHeader("p.html") + `export type MarkupView = {
  readonly screen: {
    readonly form: {
      readonly agree: boolean;
      readonly alias: string | number;
      readonly other: boolean;
    };
    readonly isEmpty: boolean;
    readonly isOpen: boolean;
    readonly isSmall: boolean;
    readonly open?: string | number | boolean | null;
    readonly title: string | number;
  };
};

export type MarkupAction = never;

export type MarkupSubmit = never;
`
	if got != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

// A list: its row type comes from inside the template, relative to the item;
// what stands beside the template is in the outer scope. Lists nest.
func TestMarkupLists(t *testing.T) {
	got := gen(t, `
<ul data-list="days">
  <li data-field="caption"></li>
  <template data-key="key"><li><span data-field="day"></span>
    <ol data-list="lessons"><template data-key="id"><li data-show="isHeld"></li></template></ol>
  </li></template>
</ul>`)
	want := markupHeader("p.html") + `export type MarkupView = {
  readonly caption: string | number;
  readonly days: readonly {
    readonly day: string | number;
    readonly key: string | number;
    readonly lessons: readonly {
      readonly id: string | number;
      readonly isHeld: boolean;
    }[];
  }[];
};

export type MarkupAction = never;

export type MarkupSubmit = never;
`
	if got != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

// One field read by two attributes takes what both accept: text and an
// attribute → text, required; an attribute twice stays optional.
func TestMarkupSharedFieldNarrows(t *testing.T) {
	got := gen(t, `<p data-field="a" data-attr-title="a"></p><p data-attr-x="b" data-attr-y="b"></p>`)
	if !strings.Contains(got, "  readonly a: string | number;\n") {
		t.Errorf("text + attr should be required text:\n%s", got)
	}
	if !strings.Contains(got, "  readonly b?: string | number | boolean | null;\n") {
		t.Errorf("attr + attr should stay optional:\n%s", got)
	}
}

func TestMarkupActionsAndSubmits(t *testing.T) {
	got := gen(t, `
<button data-action="open"></button>
<button data-action="open" data-confirm="t.sure"></button>
<input data-action="input:filter">
<form data-submit="save"><button data-action="click:cancel"></button></form>
<template><form data-submit="add"></form></template>`)
	for _, want := range []string{
		"export type MarkupAction = \"cancel\" | \"filter\" | \"open\";\n",
		"export type MarkupSubmit = \"add\" | \"save\";\n",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in\n%s", want, got)
		}
	}
}

func TestMarkupRefuses(t *testing.T) {
	for name, tc := range map[string]struct{ body, says string }{
		"text and flag":         {`<p data-field="a" data-show="a"></p>`, `"a"`},
		"flag and text":         {`<p data-show="a" data-field="a"></p>`, `"a"`},
		"leaf and object":       {`<p data-field="a"></p><p data-field="a.b"></p>`, `"a"`},
		"object and leaf":       {`<p data-field="a.b"></p><p data-field="a"></p>`, `"a"`},
		"list and leaf":         {`<ul data-list="a"><template data-key="k"><li></li></template></ul><p data-field="a"></p>`, `"a"`},
		"list without template": {`<ul data-list="a"></ul>`, `"a"`},
		"two templates":         {`<ul data-list="a"><template data-key="k"></template><template data-key="k"></template></ul>`, `"a"`},
		"template without key":  {`<ul data-list="a"><template><li></li></template></ul>`, `"a"`},
		"bad path":              {`<p data-field="a-b"></p>`, `"a-b"`},
		"digit segment":         {`<p data-show="a.1"></p>`, `"a.1"`},
		"bad action":            {`<p data-action="a:b:c"></p>`, `"a:b:c"`},
		"bad submit":            {`<form data-submit="x y"></form>`, `"x y"`},
		"key not in catalog":    {`<p data-t="t.nope"></p>`, `"t.nope"`},
		"attr key not in cat":   {`<p data-t-aria-label="t.gone"></p>`, `"t.gone"`},
		"in a template":         {`<template><p data-t="t.hid"></p></template>`, `"t.hid"`},
		"confirm not in cat":    {`<button data-action="a" data-confirm="t.ask"></button>`, `"t.ask"`},
	} {
		t.Run(name, func(t *testing.T) {
			if err := genErr(t, tc.body); !strings.Contains(err.Error(), tc.says) {
				t.Errorf("error should name %s: %v", tc.says, err)
			}
		})
	}
}

// Every missing catalog key is named at once, sorted, not only the first.
func TestMarkupNamesAllMissingKeys(t *testing.T) {
	err := genErr(t, `<p data-t="t.z"></p><p data-t="t.title"></p><p data-t="t.a"></p>`)
	if !strings.Contains(err.Error(), `"t.a", "t.z"`) {
		t.Errorf("want both keys sorted: %v", err)
	}
}

func TestRunMarkupWriteCheckAndDrift(t *testing.T) {
	dir := t.TempDir()
	page := filepath.Join(dir, "index.html")
	cat := writeCatalog(t, dir, `{"t.title": "x"}`)
	out := filepath.Join(dir, "markup.gen.ts")
	if err := os.WriteFile(page, []byte(`<p data-t="t.title" data-field="a"></p>`), 0o644); err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	args := []string{"markup", "-html", page, "-catalog", cat, "-out", out}
	if code := dispatch(args, &stderr); code != 0 {
		t.Fatalf("write: exit %d: %s", code, stderr.String())
	}
	if code := dispatch(append([]string{"markup", "-check"}, args[1:]...), &stderr); code != 0 {
		t.Fatalf("check after write: exit %d: %s", code, stderr.String())
	}
	if err := os.WriteFile(page, []byte(`<p data-field="b"></p>`), 0o644); err != nil {
		t.Fatal(err)
	}
	stderr.Reset()
	if code := dispatch(append([]string{"markup", "-check"}, args[1:]...), &stderr); code != 1 {
		t.Fatalf("drift: exit %d, want 1", code)
	}
	if !strings.Contains(stderr.String(), "go-task -d open-src/web gen") {
		t.Errorf("message should say how to regenerate: %s", stderr.String())
	}
}

func TestRunMarkupBrokenPageWritesNothing(t *testing.T) {
	dir := t.TempDir()
	page := filepath.Join(dir, "index.html")
	cat := writeCatalog(t, dir, `{}`)
	out := filepath.Join(dir, "markup.gen.ts")
	if err := os.WriteFile(page, []byte(`<p data-t="t.none"></p>`), 0o644); err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	if code := dispatch([]string{"markup", "-html", page, "-catalog", cat, "-out", out}, &stderr); code != 1 {
		t.Fatalf("exit %d, want 1", code)
	}
	if _, err := os.Stat(out); !os.IsNotExist(err) {
		t.Errorf("output written from a broken page: %v", err)
	}
}

// Only an <input type="checkbox"> holds a flag; a select is text whatever
// its type attribute says.
func TestMarkupCheckboxIsAnInput(t *testing.T) {
	got := gen(t, `<select type="checkbox" data-value="a"></select>`)
	if !strings.Contains(got, "  readonly a: string | number;\n") {
		t.Errorf("select should be text:\n%s", got)
	}
}

// Two lists over one path share the row: fields of both templates.
func TestMarkupListTwiceSharesRow(t *testing.T) {
	got := gen(t, `
<ul data-list="a"><template data-key="k"><li data-field="x"></li></template></ul>
<ol data-list="a"><template data-key="k"><li data-show="y"></li></template></ol>`)
	for _, want := range []string{"readonly x: string | number;", "readonly y: boolean;"} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in\n%s", want, got)
		}
	}
}

func TestMarkupRefusesUppercaseEvent(t *testing.T) {
	if err := genErr(t, `<p data-action="Input:filter"></p>`); !strings.Contains(err.Error(), `"Input:filter"`) {
		t.Errorf("error should name the action: %v", err)
	}
}
