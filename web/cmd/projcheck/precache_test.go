package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func writeTree(t *testing.T, files map[string]string) string {
	t.Helper()
	dir := t.TempDir()
	for rel, body := range files {
		p := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return dir
}

type readBack struct {
	Version string `json:"version"`
	Files   []struct {
		Path   string `json:"path"`
		SHA256 string `json:"sha256"`
	} `json:"files"`
}

func runPrecacheIn(t *testing.T, dir, version string) (string, []byte) {
	t.Helper()
	var out, errOut bytes.Buffer
	if code := runPrecache([]string{"-version", version, dir}, &out, &errOut); code != 0 {
		t.Fatalf("precache: exit %d: %s", code, errOut.String())
	}
	written, err := os.ReadFile(filepath.Join(dir, "precache.json"))
	if err != nil {
		t.Fatal(err)
	}
	return out.String(), written
}

func TestPrecacheListsShippedFilesSorted(t *testing.T) {
	dir := writeTree(t, map[string]string{
		"index.html":                  "<!doctype html>",
		"app.js":                      "x",
		"app.js.map":                  "{}",
		"sw.js":                       "self",
		"precache.json":               "{}",
		".hidden":                     "h",
		".cache/app.js":               "c",
		"vendor/beercss/beer.min.css": "b",
		"vendor/beercss/README.md":    "r",
		"app.css.tmp":                 "half-written",
	})
	_, written := runPrecacheIn(t, dir, "dev")
	var doc readBack
	if err := json.Unmarshal(written, &doc); err != nil {
		t.Fatal(err)
	}
	var paths []string
	for _, f := range doc.Files {
		paths = append(paths, f.Path)
	}
	want := []string{"app.js", "index.html", "vendor/beercss/README.md", "vendor/beercss/beer.min.css"}
	if !slices.Equal(paths, want) {
		t.Fatalf("paths %q, want %q (sorted; no sw.js, precache.json, source maps, dotfiles, .tmp)", paths, want)
	}
	if doc.Files[0].SHA256 != "2d711642b726b04401627ca9fbac32f5c8530fb1903cc4db02258717921a4881" {
		t.Fatalf("sha256 of app.js: %s, want sha256(\"x\")", doc.Files[0].SHA256)
	}
}

func TestPrecacheKeepsVersionAsString(t *testing.T) {
	dir := writeTree(t, map[string]string{"app.js": "x"})
	_, written := runPrecacheIn(t, dir, "0123abcd")
	var doc readBack
	if err := json.Unmarshal(written, &doc); err != nil {
		t.Fatal(err)
	}
	if doc.Version != "0123abcd" {
		t.Fatalf("version %q", doc.Version)
	}
	if !strings.Contains(string(written), `"version":"0123abcd"`) {
		t.Fatalf("version is not a JSON string: %s", written)
	}
}

func TestPrecachePrintsHashOfWrittenBytes(t *testing.T) {
	dir := writeTree(t, map[string]string{"app.js": "x", "index.html": "i"})
	printed, written := runPrecacheIn(t, dir, "dev")
	sum := sha256.Sum256(written)
	want := hex.EncodeToString(sum[:])[:16]
	if printed != want+"\n" {
		t.Fatalf("printed %q, want %q (first 16 hex of sha256 of precache.json)", printed, want)
	}
}

func TestPrecacheIsDeterministic(t *testing.T) {
	dir := writeTree(t, map[string]string{"app.js": "x", "index.html": "i", "vendor/a.css": "a"})
	h1, b1 := runPrecacheIn(t, dir, "dev")
	// A second run sees the first precache.json and must skip it.
	h2, b2 := runPrecacheIn(t, dir, "dev")
	if h1 != h2 || !bytes.Equal(b1, b2) {
		t.Fatalf("two runs differ:\n%s\n%s", b1, b2)
	}
	h3, _ := runPrecacheIn(t, dir, "dev2")
	if h3 == h1 {
		t.Fatal("the version is part of the document, so of its hash")
	}
	if err := os.WriteFile(filepath.Join(dir, "app.js"), []byte("y"), 0o644); err != nil {
		t.Fatal(err)
	}
	h4, _ := runPrecacheIn(t, dir, "dev")
	if h4 == h1 {
		t.Fatal("a changed file must change the hash")
	}
	if _, err := os.Stat(filepath.Join(dir, "precache.json.tmp")); !os.IsNotExist(err) {
		t.Fatalf("temporary file left behind: %v", err)
	}
}

func TestPrecacheRefusesBadArguments(t *testing.T) {
	for _, args := range [][]string{
		{t.TempDir()},                        // no version
		{"-version", "dev"},                  // no directory
		{"-version", "dev", t.TempDir()},     // empty directory
		{"-version", "dev", "/no/such/dir/"}, // missing directory
	} {
		var out, errOut bytes.Buffer
		if code := runPrecache(args, &out, &errOut); code == 0 || out.Len() != 0 {
			t.Errorf("%q: exit %d, stdout %q", args, code, out.String())
		}
	}
}

func TestUnknownCommandNamesToolRebuild(t *testing.T) {
	var errOut bytes.Buffer
	if code := dispatch([]string{"nosuch"}, &errOut); code != 2 {
		t.Fatalf("exit %d", code)
	}
	if !strings.Contains(errOut.String(), `unknown command "nosuch"`) || !strings.Contains(errOut.String(), "go-task -d open-src/web tools") {
		t.Fatalf("message: %s", errOut.String())
	}
}
