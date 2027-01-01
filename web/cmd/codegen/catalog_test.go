package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCatalogKeysSortedUnionOnSeveralLines(t *testing.T) {
	long := strings.Repeat("k", 90)
	got, err := catalogKeys([]byte(`{"`+long+`": "y", "b": "x"}`), "c.json")
	if err != nil {
		t.Fatal(err)
	}
	want := header("c.json") +
		"export type CatalogKey =\n" +
		"  | \"b\"\n" +
		"  | \"" + long + "\";\n"
	if string(got) != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

func TestCatalogKeysOneLineWhenItFits(t *testing.T) {
	got, err := catalogKeys([]byte(`{"nav.main": "x", "app.name": "y"}`), "c.json")
	if err != nil {
		t.Fatal(err)
	}
	want := header("c.json") + "export type CatalogKey = \"app.name\" | \"nav.main\";\n"
	if string(got) != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

// Exactly the line width (100) still fits; one more character breaks it,
// the way Biome does: a lone literal moves to the next line, several get one
// line each with a leading bar.
func TestCatalogKeysLineWidthEdge(t *testing.T) {
	prefix := len(`export type CatalogKey = "`) + len(`";`)
	fit := strings.Repeat("a", 100-prefix)
	for name, tc := range map[string]struct{ in, want string }{
		"one key, 100": {`{"` + fit + `": ""}`, `export type CatalogKey = "` + fit + `";` + "\n"},
		"one key, 101": {`{"` + fit + `a": ""}`, "export type CatalogKey =\n  \"" + fit + "a\";\n"},
		"two keys, 100": {
			`{"b": "", "` + fit[6:] + `": ""}`,
			`export type CatalogKey = "` + fit[6:] + `" | "b";` + "\n",
		},
		"two keys, 101": {
			`{"b": "", "` + fit[5:] + `": ""}`,
			"export type CatalogKey =\n  | \"" + fit[5:] + "\"\n  | \"b\";\n",
		},
	} {
		t.Run(name, func(t *testing.T) {
			got, err := catalogKeys([]byte(tc.in), "c.json")
			if err != nil {
				t.Fatal(err)
			}
			if want := header("c.json") + tc.want; string(got) != want {
				t.Errorf("got\n%s\nwant\n%s", got, want)
			}
		})
	}
}

func TestCatalogKeysEmptyIsNever(t *testing.T) {
	got, err := catalogKeys([]byte(`{}`), "c.json")
	if err != nil {
		t.Fatal(err)
	}
	if want := header("c.json") + "export type CatalogKey = never;\n"; string(got) != want {
		t.Errorf("got\n%s\nwant\n%s", got, want)
	}
}

// A key goes into a TypeScript string literal: quotes and backslashes are
// escaped, not copied.
func TestCatalogKeysEscapes(t *testing.T) {
	got, err := catalogKeys([]byte(`{"a\"b\\c": ""}`), "c.json")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(got), `"a\"b\\c"`) {
		t.Errorf("key not escaped:\n%s", got)
	}
}

func TestCatalogKeysRefusesBrokenCatalogs(t *testing.T) {
	for name, in := range map[string]string{
		"duplicate key":  `{"a": "x", "b": "y", "a": "z"}`,
		"number value":   `{"a": 1}`,
		"nested object":  `{"a": {"b": "c"}}`,
		"array value":    `{"a": ["b"]}`,
		"null value":     `{"a": null}`,
		"not an object":  `["a"]`,
		"trailing data":  `{"a": "x"} {}`,
		"truncated":      `{"a": "x"`,
		"empty input":    ``,
		"invalid syntax": `{"a" "x"}`,
	} {
		t.Run(name, func(t *testing.T) {
			if got, err := catalogKeys([]byte(in), "c.json"); err == nil {
				t.Errorf("no error, got\n%s", got)
			}
		})
	}
}

func TestDuplicateKeyNamesTheKey(t *testing.T) {
	_, err := catalogKeys([]byte(`{"nav.main": "x", "nav.main": "z"}`), "c.json")
	if err == nil || !strings.Contains(err.Error(), `"nav.main"`) {
		t.Errorf("error should name the key: %v", err)
	}
}

func writeCatalog(t *testing.T, dir, body string) string {
	t.Helper()
	p := filepath.Join(dir, "ru.json")
	if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestRunCatalogWritesThenCheckPasses(t *testing.T) {
	dir := t.TempDir()
	in := writeCatalog(t, dir, `{"a": "x"}`)
	out := filepath.Join(dir, "keys.gen.ts")
	var stderr bytes.Buffer
	if code := dispatch([]string{"catalog", "-in", in, "-out", out}, &stderr); code != 0 {
		t.Fatalf("write: exit %d: %s", code, stderr.String())
	}
	if code := dispatch([]string{"catalog", "-check", "-in", in, "-out", out}, &stderr); code != 0 {
		t.Fatalf("check after write: exit %d: %s", code, stderr.String())
	}
}

func TestRunCatalogCheckFailsOnDriftAndLeavesFile(t *testing.T) {
	dir := t.TempDir()
	in := writeCatalog(t, dir, `{"a": "x", "b": "y"}`)
	out := filepath.Join(dir, "keys.gen.ts")
	stale := "stale\n"
	if err := os.WriteFile(out, []byte(stale), 0o644); err != nil {
		t.Fatal(err)
	}
	var stderr bytes.Buffer
	if code := dispatch([]string{"catalog", "-check", "-in", in, "-out", out}, &stderr); code != 1 {
		t.Fatalf("exit %d, want 1", code)
	}
	if !strings.Contains(stderr.String(), "go-task -d open-src/web gen") {
		t.Errorf("message should say how to regenerate: %s", stderr.String())
	}
	if b, _ := os.ReadFile(out); string(b) != stale {
		t.Errorf("-check rewrote the file: %q", b)
	}
}

func TestRunCatalogCheckFailsWhenFileMissing(t *testing.T) {
	dir := t.TempDir()
	in := writeCatalog(t, dir, `{"a": "x"}`)
	var stderr bytes.Buffer
	code := dispatch([]string{"catalog", "-check", "-in", in, "-out", filepath.Join(dir, "none.ts")}, &stderr)
	if code != 1 {
		t.Fatalf("exit %d, want 1", code)
	}
}

func TestRunCatalogBrokenCatalogWritesNothing(t *testing.T) {
	dir := t.TempDir()
	in := writeCatalog(t, dir, `{"a": 1}`)
	out := filepath.Join(dir, "keys.gen.ts")
	var stderr bytes.Buffer
	if code := dispatch([]string{"catalog", "-in", in, "-out", out}, &stderr); code != 1 {
		t.Fatalf("exit %d, want 1", code)
	}
	if _, err := os.Stat(out); !os.IsNotExist(err) {
		t.Errorf("output written from a broken catalog: %v", err)
	}
}

func TestUnknownCommandSaysRebuild(t *testing.T) {
	var stderr bytes.Buffer
	if code := dispatch([]string{"nosuch"}, &stderr); code != 2 {
		t.Fatalf("exit %d, want 2", code)
	}
	if !strings.Contains(stderr.String(), "go-task") {
		t.Errorf("should say how to rebuild: %s", stderr.String())
	}
}

func TestRunCatalogUsageErrors(t *testing.T) {
	for name, args := range map[string][]string{
		"no command": {},
		"no -out":    {"catalog", "-in", "ru.json"},
		"stray arg":  {"catalog", "-in", "ru.json", "-out", "k.ts", "extra"},
	} {
		t.Run(name, func(t *testing.T) {
			var stderr bytes.Buffer
			if code := dispatch(args, &stderr); code != 2 {
				t.Errorf("exit %d, want 2", code)
			}
		})
	}
}
