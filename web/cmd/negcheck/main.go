// Command negcheck proves that the guard rails still fire. Every file under
// checks/ is a small program that breaks exactly one rule and names, in its
// leading comments, the diagnostic it must produce:
//
//	// expect: tsgo TS2532
//	// expect: biome lint/suspicious/noExplicitAny
//	// expect: biome z4ka/domain-no-as          (GritQL rule in rules/)
//	// expect: projcheck domain-imports
//	// expect: deno Requires env access         (substring of deno test output)
//	// expect: pass                             (every tool must accept it)
//
// Pages (checks/static/*.html) say it in leading HTML comments; the page
// check (browsertest page) loads each with the app bundle and the token is a
// substring of a problem it reports for that page:
//
//	<!-- expect: page no action "noSuchAction" -->
//
// negcheck runs the same commands as the gate (passed in by Taskfile.yml) over
// checks/ and fails when an example does not fail for its stated reason, when
// a rule in the table below has no example, when the effective tsconfig lost a
// strict flag, or when the bundle budget no longer rejects an oversized bundle.
package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

// rules lists every enforced rule with the diagnostic that proves it. A rule
// added to tsconfig.json, biome.json, rules/ or projcheck gets a line here and
// an example in checks/ in the same change.
var rules = []struct{ tool, token, what string }{
	{"tsgo", "TS7006", "strict: noImplicitAny"},
	{"tsgo", "TS18048", "strict: strictNullChecks"},
	{"tsgo", "TS2532", "noUncheckedIndexedAccess"},
	{"tsgo", "TS2375", "exactOptionalPropertyTypes"},
	{"tsgo", "TS4114", "noImplicitOverride"},
	{"tsgo", "TS7030", "noImplicitReturns"},
	{"tsgo", "TS7029", "noFallthroughCasesInSwitch"},
	{"tsgo", "TS4111", "noPropertyAccessFromIndexSignature"},
	{"tsgo", "TS1484", "verbatimModuleSyntax"},
	{"tsgo", "TS2748", "isolatedModules (also implied by verbatimModuleSyntax)"},
	{"tsgo", "TS1294", "erasableSyntaxOnly: enum, namespace, parameter properties"},
	{"tsgo", "TS2584", "domain has no DOM lib (tsconfig.domain.json)"},
	{"tsgo", "TS2571", "JSON.parse returns unknown (src/lib-strict.d.ts)"},
	{"tsgo", "TS18046", "Response.json() returns unknown (src/lib-strict-dom.d.ts)"},
	{"tsgo", "TS2820", "catalog keys in shell code are CatalogKey (src/i18n/keys.gen.ts, go-task gen)"},
	{"tsgo", "TS2322", "the drawn view has the type of the page (src/shell/markup.gen.ts, go-task gen)"},
	{"tsgo", "TS2740", "every action the page names has a handler (src/shell/markup.gen.ts, go-task gen)"},
	{"biome", "lint/suspicious/noExplicitAny", "no any"},
	{"biome", "lint/style/noNonNullAssertion", "no non-null !"},
	{"biome", "lint/style/noEnum", "no enum"},
	{"biome", "lint/style/noNamespace", "no namespace"},
	{"biome", "lint/correctness/noUnusedVariables", "unused variables"},
	{"biome", "lint/correctness/noUnusedImports", "unused imports"},
	{"biome", "lint/correctness/noUnusedFunctionParameters", "unused parameters"},
	{"biome", "lint/nursery/noFloatingPromises", "floating promises"},
	{"biome", "lint/nursery/noMisusedPromises", "promise in a condition"},
	{"biome", "lint/correctness/useImportExtensions", "relative imports end in .ts"},
	{"biome", "lint/suspicious/noTsIgnore", "no @ts-ignore"},
	{"biome", "lint/style/noRestrictedGlobals", "Deno only in tests"},
	{"biome", "z4ka/no-html-sink", "no innerHTML/outerHTML/insertAdjacentHTML/document.write"},
	{"biome", "z4ka/no-secure-context-only", "no crypto.randomUUID (missing over plain HTTP)"},
	{"biome", "z4ka/domain-no-class", "domain: no classes"},
	{"biome", "z4ka/domain-no-as", "domain: as only in *.brand.ts"},
	{"biome", "z4ka/domain-no-clock", "domain: no clock reads"},
	{"projcheck", "domain-imports", "domain imports only the domain"},
	{"projcheck", "bind-imports", "bind imports only bind"},
	{"projcheck", "testing-only-in-tests", "src/testing/ only from tests"},
	{"projcheck", "no-suppression", "no suppression comments"},
	{"deno", "Requires env access", "tests run without permissions"},
	{"deno", "Requires read access", "tests run without permissions"},
	{"deno", "Requires net access", "tests run without permissions"},
	{"page", `no action "noSuchAction"`, "the page names only actions the code has"},
	{"page", `no submit handler "noSuchForm"`, "the page names only submit handlers the code has"},
	{"page", `"panel.filter-all" is not a path`, "catalog keys are bind paths: no hyphens"},
	{"page", `"series.day.1" is not a path`, "catalog keys are bind paths: no digit segments"},
	{"page", `data-missing="panel.noSuchKey"`, "every key of the page is in the catalog"},
	{"page", "Content Security Policy", "the page runs under the release CSP"},
	{"page", "has no Content-Security-Policy meta", "the page carries the release CSP itself"},
	{"page", "Content-Security-Policy meta differs from the release CSP", "the page's CSP is the release CSP, not a weaker one"},
	{"page", "the bundle did not run", "the page loads the app bundle"},
	{"page", "data-cloak", "nothing stays cloaked after the first render"},
	{"page", "never ready", "the first render completes (<html data-app-ready>)"},
	{"page", "thrown 150 ms after ready", "errors shortly after ready are caught (the quiet period)"},
	{"page", "thrown 150 ms after the last console message", "every console message restarts the quiet period"},
	{"page", `data-t="panel.onlyInTemplate" in a <template>`, "keys inside templates are in the catalog"},
	{"page", `data-t-aria-label="panel.attrOnlyInTemplate" in a <template>`, "data-t-* keys inside nested templates are in the catalog"},
}

// strictFlags is the strict compiler flag set (README.md).
var strictFlags = []string{
	"strict", "noUncheckedIndexedAccess", "exactOptionalPropertyTypes",
	"noImplicitOverride", "noImplicitReturns", "noFallthroughCasesInSwitch",
	"noPropertyAccessFromIndexSignature", "verbatimModuleSyntax",
	"isolatedModules", "erasableSyntaxOnly",
}

type expect struct{ tool, token string }

type diag struct{ tool, token, text string }

var (
	reExpect     = regexp.MustCompile(`^//\s*expect:\s*(\S+)\s*(.*?)\s*$`)
	reExpectHTML = regexp.MustCompile(`^<!--\s*expect:\s*(\S+)\s*(.*?)\s*-->$`)
)

func main() {
	dir := flag.String("dir", "checks", "directory with negative examples")
	tsgo := flag.String("tsgo", ".bin/tsgo", "tsgo binary")
	biome := flag.String("biome-lint", "", "the gate's biome lint command, without paths")
	projcheck := flag.String("projcheck", ".bin/projcheck", "projcheck binary")
	denoTest := flag.String("deno-test", "", "the gate's deno test command, without paths")
	pageCheck := flag.String("page", "", "the gate's page check command (browsertest page ...), without pages")
	tsconfigs := flag.String("tsconfigs", "tsconfig.json,tsconfig.domain.json,tsconfig.sw.json", "project tsconfigs that must carry the strict flags")
	flag.Parse()

	var failures []string
	fail := func(format string, a ...any) { failures = append(failures, fmt.Sprintf(format, a...)) }

	expects, err := readExpectations(*dir)
	if err != nil {
		fatal(err)
	}
	if len(expects) == 0 {
		fatal(fmt.Errorf("no examples under %s", *dir))
	}

	diags := map[string][]diag{} // by file path, slash-separated
	add := func(file string, d diag) {
		file = filepath.ToSlash(filepath.Clean(file))
		diags[file] = append(diags[file], d)
	}

	if *biome == "" || *denoTest == "" || *pageCheck == "" {
		fatal(fmt.Errorf("-biome-lint, -deno-test and -page are required"))
	}

	// All tool runs start at once; each result is read when needed.
	tsRuns := []<-chan string{
		start(*tsgo, "-p", filepath.Join(*dir, "tsconfig.json"), "--pretty", "false"),
		start(*tsgo, "-p", filepath.Join(*dir, "tsconfig.domain.json"), "--pretty", "false"),
	}
	bargs := append(strings.Fields(*biome), "--reporter=json", "--max-diagnostics=none", filepath.Join(*dir, "src"))
	biomeRun := start(bargs[0], bargs[1:]...)
	projRun := start(*projcheck, "src", "-root", *dir)
	denoRuns := map[string]<-chan string{}
	for file, exps := range expects {
		if hasTool(exps, "deno") {
			dargs := append(strings.Fields(*denoTest), file)
			denoRuns[file] = start(dargs[0], dargs[1:]...)
		}
	}
	var pages []string
	for file := range expects {
		if strings.HasSuffix(file, ".html") {
			pages = append(pages, file)
		}
	}
	sort.Strings(pages)
	var pageRun <-chan string
	if len(pages) > 0 {
		pargs := append(strings.Fields(*pageCheck), pages...)
		pageRun = start(pargs[0], pargs[1:]...)
	}
	cfgList := strings.Split(*tsconfigs, ",")
	cfgRuns := make([]<-chan string, len(cfgList))
	for i, cfg := range cfgList {
		cfgRuns[i] = start(*tsgo, "-p", cfg, "--showConfig")
	}

	// tsgo: both check configs (the full one and the DOM-less domain one).
	reTS := regexp.MustCompile(`(?m)^(\S+?)\(\d+,\d+\): error (TS\d+):`)
	for _, r := range tsRuns {
		for _, m := range reTS.FindAllStringSubmatch(<-r, -1) {
			add(m[1], diag{"tsgo", m[2], m[0]})
		}
	}

	// biome: JSON report; plugin diagnostics are named by their message prefix.
	var report struct {
		Diagnostics []struct {
			Severity, Message, Category string
			Location                    struct{ Path string }
		}
	}
	bout := <-biomeRun
	// The JSON reporter is marked experimental by Biome; the version is pinned.
	if i := strings.IndexByte(bout, '{'); i < 0 || json.NewDecoder(strings.NewReader(bout[i:])).Decode(&report) != nil {
		fatal(fmt.Errorf("biome: cannot read JSON report:\n%s", bout))
	}
	for _, d := range report.Diagnostics {
		tok := d.Category
		if tok == "plugin" {
			tok, _, _ = strings.Cut(d.Message, ":")
		}
		if d.Severity == "error" || d.Severity == "warning" {
			add(d.Location.Path, diag{"biome", tok, d.Message})
		}
	}

	// projcheck.
	reProj := regexp.MustCompile(`(?m)^(\S+?):\d+: \[([a-z-]+)\]`)
	for _, m := range reProj.FindAllStringSubmatch(<-projRun, -1) {
		add(m[1], diag{"projcheck", m[2], m[0]})
	}

	// deno: each test file under checks/deno/ separately; the token is a
	// substring of its output.
	for file, r := range denoRuns {
		out := <-r
		for _, e := range expects[file] {
			if e.tool == "deno" && strings.Contains(out, e.token) {
				add(file, diag{"deno", e.token, e.token})
			}
		}
	}

	// page: one run over every page; a problem line is "PAGE: problem" and the
	// token is a substring of the page's problems.
	if pageRun != nil {
		problems := map[string]string{}
		for _, line := range strings.Split(<-pageRun, "\n") {
			file, problem, found := strings.Cut(line, ": ")
			if found {
				file = filepath.ToSlash(filepath.Clean(file))
				problems[file] += problem + "\n"
			}
		}
		for _, file := range pages {
			for _, e := range expects[file] {
				if e.tool == "page" && strings.Contains(problems[file], e.token) {
					add(file, diag{"page", e.token, e.token})
				}
			}
			if hasTool(expects[file], "pass") && problems[file] != "" {
				add(file, diag{"page", "problem", strings.TrimSpace(problems[file])})
			}
		}
	}

	// Every example fails for its stated reason; "pass" examples are clean.
	files := make([]string, 0, len(expects))
	for f := range expects {
		files = append(files, f)
	}
	sort.Strings(files)
	proven := map[expect]bool{}
	for _, f := range files {
		got := diags[f]
		for _, e := range expects[f] {
			if e.tool == "pass" {
				for _, d := range got {
					fail("%s: expected to pass every check, got %s %s", f, d.tool, d.text)
				}
				continue
			}
			if !hasDiag(got, e) {
				fail("%s: expected %s %q, got %s", f, e.tool, e.token, summary(got))
				continue
			}
			proven[e] = true
		}
	}
	for _, r := range rules {
		if !proven[expect{r.tool, r.token}] {
			fail("rule %q (%s %s) has no failing example in %s", r.what, r.tool, r.token, *dir)
		}
	}

	// The effective config still carries the strict flags; the domain and the
	// service worker configs have no DOM.
	for i, cfg := range cfgList {
		var shown struct {
			CompilerOptions map[string]any `json:"compilerOptions"`
		}
		out := <-cfgRuns[i]
		if err := json.Unmarshal([]byte(out), &shown); err != nil {
			fatal(fmt.Errorf("tsgo --showConfig %s: %v\n%s", cfg, err, out))
		}
		for _, name := range strictFlags {
			if v, _ := shown.CompilerOptions[name].(bool); !v {
				fail("%s: compiler flag %s is not true", cfg, name)
			}
		}
		if strings.Contains(cfg, "domain") || strings.HasSuffix(cfg, "tsconfig.sw.json") {
			libs, _ := json.Marshal(shown.CompilerOptions["lib"])
			if bytes.Contains(bytes.ToLower(libs), []byte(`"dom`)) {
				fail("%s: lib %s includes DOM; it is checked without it", cfg, libs)
			}
		}
	}

	// tsconfig.json spells out every strict flag itself: --showConfig reports
	// isolatedModules as on whenever verbatimModuleSyntax is, so a dropped
	// line would go unnoticed there.
	raw, err := os.ReadFile("tsconfig.json")
	if err != nil {
		fatal(err)
	}
	for _, name := range strictFlags {
		if !regexp.MustCompile(`"` + name + `"\s*:\s*true`).Match(raw) {
			fail("tsconfig.json: does not set %q: true itself", name)
		}
	}

	// The bundle budget rejects an incompressible bundle of 400 KB.
	blob := make([]byte, 400*1024)
	_, _ = rand.Read(blob)
	cmd := exec.Command(*projcheck, "budget", "-")
	cmd.Stdin = bytes.NewReader(blob)
	bud, err := cmd.CombinedOutput()
	if err == nil || !strings.Contains(string(bud), "[bundle-budget]") {
		fail("bundle budget accepted 400 KB of random bytes: %s", bud)
	}

	// The release check rejects each forbidden string on its own and passes
	// a clean build.
	releaseCheck(*projcheck, fail)

	if len(failures) > 0 {
		fmt.Fprintf(os.Stderr, "negcheck: %d problem(s) — a guard rail stopped firing or an example is wrong:\n", len(failures))
		for _, f := range failures {
			fmt.Fprintln(os.Stderr, "  "+f)
		}
		fmt.Fprintln(os.Stderr, "See web/README.md («Как добавить правило»).")
		os.Exit(1)
	}
	fmt.Printf("negcheck: %d examples (%d pages), %d rules fire as expected, strict flags present, budget rejects oversize, release check rejects debug code\n", len(files), len(pages), len(rules))
}

// releaseCheck: one file per string the release must not carry (written
// split, so this source is no example of it), each must be reported; a
// build without them must pass.
func releaseCheck(projcheck string, fail func(string, ...any)) {
	// In the system temp dir, removed below: a cache of this run only, so
	// parallel steps and check-outs do not share it.
	dir, err := os.MkdirTemp("", "negcheck-release-")
	if err != nil {
		fatal(err)
	}
	defer os.RemoveAll(dir)
	clean := filepath.Join(dir, "clean")
	if err := os.MkdirAll(clean, 0o755); err != nil {
		fatal(err)
	}
	if err := os.WriteFile(filepath.Join(clean, "app.js"), []byte("const ws = 'socket'; Function.prototype;\n"), 0o644); err != nil {
		fatal(err)
	}
	if out, err := exec.Command(projcheck, "release", clean).CombinedOutput(); err != nil {
		fail("release check rejected a clean build: %s", out)
	}
	for i, s := range []string{"Web" + "Socket", "new " + "Function", "unsafe" + "-eval"} {
		d := filepath.Join(dir, fmt.Sprint(i))
		if err := os.MkdirAll(filepath.Join(d, "vendor"), 0o755); err != nil {
			fatal(err)
		}
		if err := os.WriteFile(filepath.Join(d, "vendor", "x.js"), []byte("ok;\n"+s+";\n"), 0o644); err != nil {
			fatal(err)
		}
		out, err := exec.Command(projcheck, "release", d).CombinedOutput()
		if err == nil || !strings.Contains(string(out), "[release-no-debug-code]") || !strings.Contains(string(out), s) {
			fail("release check accepted a build with %q: %s", s, out)
		}
	}
}

func readExpectations(dir string) (map[string][]expect, error) {
	out := map[string][]expect{}
	err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		html := strings.HasSuffix(p, ".html")
		if err != nil || d.IsDir() || !(html || strings.HasSuffix(p, ".ts")) {
			return err
		}
		prefix, re := "//", reExpect
		if html {
			prefix, re = "<!--", reExpectHTML
		}
		text, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		var exps []expect
		for _, line := range strings.Split(string(text), "\n") {
			if !strings.HasPrefix(line, prefix) {
				break
			}
			if m := re.FindStringSubmatch(line); m != nil {
				exps = append(exps, expect{m[1], m[2]})
			}
		}
		if len(exps) == 0 {
			return fmt.Errorf("%s: no leading `%s expect: TOOL TOKEN` line", p, prefix)
		}
		for _, e := range exps {
			if html != (e.tool == "page") && e.tool != "pass" {
				return fmt.Errorf("%s: expect %s: pages take page, code takes the other tools", p, e.tool)
			}
			switch e.tool {
			case "tsgo", "biome", "projcheck", "deno", "page":
				if e.token == "" {
					return fmt.Errorf("%s: expect %s without a token", p, e.tool)
				}
			case "pass":
			default:
				return fmt.Errorf("%s: unknown tool %q in expect", p, e.tool)
			}
		}
		out[filepath.ToSlash(filepath.Clean(p))] = exps
		return nil
	})
	return out, err
}

// start runs a tool in the background; the channel yields its output.
func start(name string, args ...string) <-chan string {
	ch := make(chan string, 1)
	go func() { ch <- run(name, args...) }()
	return ch
}

// run executes a tool and returns its combined output; a non-zero exit is
// expected (the examples are wrong on purpose), a failure to start is fatal.
func run(name string, args ...string) string {
	cmd := exec.Command(name, args...)
	cmd.Env = append(os.Environ(), "NO_COLOR=1")
	out, err := cmd.CombinedOutput()
	if _, ok := err.(*exec.ExitError); err != nil && !ok {
		fatal(fmt.Errorf("%s: %v (run go-task tools)", name, err))
	}
	return string(out)
}

func hasTool(es []expect, tool string) bool {
	for _, e := range es {
		if e.tool == tool {
			return true
		}
	}
	return false
}

func hasDiag(ds []diag, e expect) bool {
	for _, d := range ds {
		if d.tool == e.tool && d.token == e.token {
			return true
		}
	}
	return false
}

func summary(ds []diag) string {
	if len(ds) == 0 {
		return "no diagnostics"
	}
	var parts []string
	for _, d := range ds {
		parts = append(parts, d.tool+" "+d.token)
	}
	return strings.Join(parts, ", ")
}

func fatal(err error) {
	fmt.Fprintln(os.Stderr, "negcheck:", err)
	os.Exit(2)
}
