package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// precacheFile is the service worker's list of what to fetch at install, in
// the build directory. The worker carries only the hash of this file (esbuild
// --define), so every change of the build gives a new worker and a new cache.
const precacheFile = "precache.json"

type precacheEntry struct {
	Path   string `json:"path"`
	SHA256 string `json:"sha256"`
}

type precacheDoc struct {
	Version string          `json:"version"`
	Files   []precacheEntry `json:"files"`
}

// runPrecache: `precache -version V DIR` writes DIR/precache.json, every
// shipped file of DIR with its SHA-256, sorted by path, and prints the first
// 16 hex digits of the SHA-256 of the written bytes (the cache identity).
func runPrecache(args []string, stdout, stderr io.Writer) int {
	fl := flag.NewFlagSet("precache", flag.ContinueOnError)
	fl.SetOutput(stderr)
	version := fl.String("version", "", "build version (APP_VERSION), kept as a string")
	if err := fl.Parse(args); err != nil {
		return 2
	}
	if *version == "" || fl.NArg() != 1 {
		fmt.Fprintln(stderr, "usage: projcheck precache -version V DIR")
		return 2
	}
	hash, err := writePrecache(fl.Arg(0), *version)
	if err != nil {
		fmt.Fprintln(stderr, "projcheck: precache:", err)
		return 2
	}
	fmt.Fprintln(stdout, hash)
	return 0
}

// skipPrecache: files that are not precached — the worker and its list
// (they are fetched by the browser itself), source maps, dotfiles and
// half-written files.
func skipPrecache(rel string) bool {
	for _, seg := range strings.Split(rel, "/") {
		if strings.HasPrefix(seg, ".") {
			return true
		}
	}
	return rel == "sw.js" || rel == precacheFile || strings.HasSuffix(rel, ".map") || strings.HasSuffix(rel, ".tmp")
}

func writePrecache(dir, version string) (string, error) {
	doc := precacheDoc{Version: version, Files: []precacheEntry{}}
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		if skipPrecache(rel) {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		sum := sha256.Sum256(b)
		doc.Files = append(doc.Files, precacheEntry{Path: rel, SHA256: hex.EncodeToString(sum[:])})
		return nil
	})
	if err != nil {
		return "", err
	}
	if len(doc.Files) == 0 {
		return "", errors.New("no files to precache in " + dir)
	}
	sort.Slice(doc.Files, func(i, j int) bool { return doc.Files[i].Path < doc.Files[j].Path })
	out, err := json.Marshal(doc)
	if err != nil {
		return "", err
	}
	out = append(out, '\n')
	// Write, then rename: a browser fetching the list never sees half of it.
	path := filepath.Join(dir, precacheFile)
	if err := os.WriteFile(path+".tmp", out, 0o644); err != nil {
		return "", err
	}
	if err := os.Rename(path+".tmp", path); err != nil {
		return "", err
	}
	sum := sha256.Sum256(out)
	return hex.EncodeToString(sum[:])[:16], nil
}
