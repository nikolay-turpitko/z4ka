// Command projcheck holds the project rules of
// README.md («Где держится каждое правило») that Biome
// cannot express: they need path resolution, see comments, or measure the
// bundle.
//
//	projcheck src [-root DIR]   rules over DIR/src (default DIR is ".")
//	projcheck budget FILE|-     gzip size of the bundle against the budget
//	projcheck release DIR       the release build in DIR carries no debug
//	                            code and no code from strings
//	projcheck gofmt [-w] DIR    gofmt of the Go sources (go/format: no
//	                            telemetry or other writes outside DIR)
//	projcheck precache -version V DIR
//	                            the service worker's precache list
//	                            DIR/precache.json; prints its hash
//	projcheck strip FILE...     removes the comments of built pages, in place
//
// Each finding is one line "path:line: [rule-id] message"; the exit code is 1
// when there is any finding.
package main

import (
	"bytes"
	"compress/gzip"
	"flag"
	"fmt"
	"go/format"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

const doc = "README.md"

// budgetGzipBytes is the load budget for a cold start: less than 300 KB
// gzip of JS for the shell and the first screen. KB is taken as 1024 bytes.
const budgetGzipBytes = 300 * 1024

type finding struct {
	file string
	line int
	rule string
	msg  string
}

func main() {
	os.Exit(dispatch(os.Args[1:], os.Stderr))
}

func dispatch(args []string, stderr io.Writer) int {
	if len(args) < 1 {
		usage()
	}
	switch args[0] {
	case "src":
		return runSrc(args[1:])
	case "budget":
		return runBudget(args[1:])
	case "release":
		return runRelease(args[1:])
	case "gofmt":
		return runGofmt(args[1:])
	case "precache":
		return runPrecache(args[1:], os.Stdout, stderr)
	case "strip":
		return runStrip(args[1:], stderr)
	default:
		// A task that calls a command this binary does not know runs an old
		// build of the tools.
		fmt.Fprintf(stderr, "projcheck: unknown command %q — rebuild the tools: go-task -d open-src/web tools\n%s\n", args[0], usageLine)
		return 2
	}
}

const usageLine = "usage: projcheck src [-root DIR] | budget FILE|- | release DIR | gofmt [-w] DIR | precache -version V DIR | strip FILE..."

func usage() {
	fmt.Fprintln(os.Stderr, usageLine)
	os.Exit(2)
}

var (
	// import ... from "x" / export ... from "x" (the clause may span lines).
	reFrom = regexp.MustCompile(`(?m)^\s*(?:import|export)\b[^;'"]*?\bfrom\s*["']([^"']+)["']`)
	// import "x" (side effect only).
	reBare = regexp.MustCompile(`(?m)^\s*import\s*["']([^"']+)["']`)
	// import("x").
	reDynamic = regexp.MustCompile(`\bimport\s*\(\s*["']([^"']+)["']`)
	// Comments that switch a check off for a line or a file.
	reSuppress = regexp.MustCompile(`biome-ignore|@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|deno-lint-ignore`)
)

func runSrc(args []string) int {
	fl := flag.NewFlagSet("src", flag.ExitOnError)
	root := fl.String("root", ".", "project root that contains src/")
	_ = fl.Parse(args)

	var found []finding
	srcDir := filepath.Join(*root, "src")
	err := filepath.WalkDir(srcDir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() || !strings.HasSuffix(p, ".ts") {
			return nil
		}
		rel, err := filepath.Rel(*root, p)
		if err != nil {
			return err
		}
		text, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		for _, f := range checkFile(filepath.ToSlash(rel), string(text)) {
			f.file = filepath.ToSlash(p)
			found = append(found, f)
		}
		return nil
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "projcheck:", err)
		return 2
	}
	sort.SliceStable(found, func(i, j int) bool {
		if found[i].file != found[j].file {
			return found[i].file < found[j].file
		}
		return found[i].line < found[j].line
	})
	for _, f := range found {
		fmt.Printf("%s:%d: [%s] %s\n", f.file, f.line, f.rule, f.msg)
	}
	if len(found) > 0 {
		return 1
	}
	return 0
}

// checkFile applies the source rules to one file; rel is its path relative to
// the project root, e.g. "src/domain/fold.ts".
func checkFile(rel, text string) []finding {
	var out []finding
	isTest := strings.HasSuffix(rel, "_test.ts") || strings.HasSuffix(rel, ".browser-test.ts")
	inDomain := strings.HasPrefix(rel, "src/domain/")
	inBind := strings.HasPrefix(rel, "src/bind/")
	inTesting := strings.HasPrefix(rel, "src/testing/")

	for _, imp := range imports(text) {
		relative := strings.HasPrefix(imp.spec, "./") || strings.HasPrefix(imp.spec, "../")
		target := ""
		if relative {
			target = path.Clean(path.Join(path.Dir(rel), imp.spec))
		}
		if inDomain {
			ok := relative && (strings.HasPrefix(target, "src/domain/") ||
				(isTest && strings.HasPrefix(target, "src/testing/")))
			if !ok {
				out = append(out, finding{line: imp.line, rule: "domain-imports", msg: fmt.Sprintf(
					"src/domain/ imports %q; the domain imports only src/domain/ (tests also src/testing/): no shell, storage, browser API or packages. See %s («Структура», «Проверки проекта»).",
					imp.spec, doc)})
			}
		}
		if inBind {
			ok := relative && (strings.HasPrefix(target, "src/bind/") ||
				(isTest && strings.HasPrefix(target, "src/testing/")))
			if !ok {
				out = append(out, finding{line: imp.line, rule: "bind-imports", msg: fmt.Sprintf(
					"src/bind/ imports %q; the bind library imports only src/bind/ (tests also src/testing/), so it can move to a project of its own. See web/src/bind/README.md.",
					imp.spec)})
			}
		}
		if !isTest && !inTesting && strings.HasPrefix(target, "src/testing/") {
			out = append(out, finding{line: imp.line, rule: "testing-only-in-tests", msg: fmt.Sprintf(
				"%q is test support; only test files (*_test.ts, *.browser-test.ts) import src/testing/. See web/README.md.", imp.spec)})
		}
	}

	for i, line := range strings.Split(text, "\n") {
		if m := reSuppress.FindString(line); m != "" {
			out = append(out, finding{line: i + 1, rule: "no-suppression", msg: fmt.Sprintf(
				"%q switches a check off; fix the code, or change the rule together with its negative example in checks/. See %s and web/README.md («Как добавить правило»).",
				m, doc)})
		}
	}
	return out
}

type importRef struct {
	spec string
	line int
}

func imports(text string) []importRef {
	var out []importRef
	for _, re := range []*regexp.Regexp{reFrom, reBare, reDynamic} {
		for _, m := range re.FindAllStringSubmatchIndex(text, -1) {
			out = append(out, importRef{
				spec: text[m[2]:m[3]],
				line: 1 + strings.Count(text[:m[2]], "\n"),
			})
		}
	}
	return out
}

func runBudget(args []string) int {
	if len(args) != 1 {
		usage()
	}
	name := args[0]
	var data []byte
	var err error
	if name == "-" {
		name = "<stdin>"
		data, err = io.ReadAll(os.Stdin)
	} else {
		data, err = os.ReadFile(name)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "projcheck:", err)
		return 2
	}
	var buf bytes.Buffer
	zw, _ := gzip.NewWriterLevel(&buf, gzip.BestCompression)
	_, _ = zw.Write(data)
	_ = zw.Close()
	size := buf.Len()
	pct := 100 * float64(size) / budgetGzipBytes
	if size >= budgetGzipBytes {
		fmt.Printf("%s:1: [bundle-budget] %d B gzip (%d B raw) is over the load budget of %d B gzip (%.0f%%). See %s (bundle-budget).\n",
			name, size, len(data), budgetGzipBytes, pct, doc)
		return 1
	}
	fmt.Printf("bundle-budget: %s %d B gzip (%d B raw), %.1f%% of %d B\n", name, size, len(data), pct, budgetGzipBytes)
	return 0
}

// releaseForbidden: strings no file of a release build may contain. The
// release talks to no server and runs no code it did not ship: no WebSocket
// (the app needs none yet), no code from strings (new Function; eval itself is
// refused by the release CSP, and 'unsafe-eval' must not loosen it). The check
// proves an absence, so it scans every file of the build, source map included.
var releaseForbidden = []string{"WebSocket", "new Function", "unsafe-eval"}

func runRelease(args []string) int {
	if len(args) != 1 {
		usage()
	}
	var found []finding
	files := 0
	err := filepath.WalkDir(args[0], func(p string, d fs.DirEntry, err error) error {
		if err != nil || !d.Type().IsRegular() {
			return err
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		files++
		for _, s := range releaseForbidden {
			if i := bytes.Index(data, []byte(s)); i >= 0 {
				found = append(found, finding{p, 1 + bytes.Count(data[:i], []byte("\n")), "release-no-debug-code",
					fmt.Sprintf("the release build contains %q; a release carries no debug code and no code from strings (README, «Где держится каждое правило»)", s)})
			}
		}
		return nil
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "projcheck:", err)
		return 2
	}
	if files == 0 {
		fmt.Fprintf(os.Stderr, "projcheck: release: no files in %s\n", args[0])
		return 2
	}
	for _, f := range found {
		fmt.Printf("%s:%d: [%s] %s\n", f.file, f.line, f.rule, f.msg)
	}
	if len(found) > 0 {
		return 1
	}
	fmt.Printf("release: %d files in %s, none carries %s\n", files, args[0], strings.Join(releaseForbidden, ", "))
	return 0
}

func runGofmt(args []string) int {
	fl := flag.NewFlagSet("gofmt", flag.ExitOnError)
	write := fl.Bool("w", false, "rewrite files instead of listing them")
	_ = fl.Parse(args)
	if fl.NArg() != 1 {
		usage()
	}
	bad := 0
	err := filepath.WalkDir(fl.Arg(0), func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(p, ".go") {
			return err
		}
		src, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		out, err := format.Source(src)
		if err != nil {
			return fmt.Errorf("%s: %w", p, err)
		}
		if bytes.Equal(src, out) {
			return nil
		}
		if *write {
			return os.WriteFile(p, out, 0o644)
		}
		fmt.Printf("%s:1: [gofmt] not gofmt-formatted; run go-task fmt\n", p)
		bad++
		return nil
	})
	if err != nil {
		fmt.Fprintln(os.Stderr, "projcheck:", err)
		return 2
	}
	if bad > 0 {
		return 1
	}
	return 0
}
