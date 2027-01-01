// Command browsertest runs the *.browser-test.ts files in a real Chromium
// (Chrome for Testing's headless shell, pinned in scripts/tools.sh), driven
// over the DevTools protocol with chromedp.
//
// It bundles every test file with esbuild into one script, serves it on
// 127.0.0.1 under the release CSP (releaseCSP, a header: no eval, own origin
// only), runs it once, and reads the results the page writes into
// <html data-test-results>. Exit status 1 if any test fails, 2 on setup errors.
//
// `browsertest page PAGE...` checks the app page instead (page.go).
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/chromedp"
)

// releaseCSP is the Content-Security-Policy of the release: only our own
// origin, no eval, data: only for images (Beer CSS keeps one in --image), no
// form submission anywhere. Both modes serve it as a header on every
// response; the page check also requires static/index.html, the file that
// ships, to carry exactly this policy in its own <meta>.
const releaseCSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; " +
	"connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'"

// page hosts the browser tests; its policy is the header (releaseCSP).
const page = `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<script type="module" src="tests.js"></script>
</head><body></body></html>`

// withCSP serves every response under the release CSP.
func withCSP(h http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", releaseCSP)
		h.ServeHTTP(w, r)
	})
}

type result struct {
	Name  string `json:"name"`
	OK    bool   `json:"ok"`
	Error string `json:"error"`
}

func main() {
	if len(os.Args) > 1 && os.Args[1] == "page" {
		os.Exit(pageMain(os.Args[2:]))
	}
	src := flag.String("src", "src", "directory searched for *.browser-test.ts")
	work := flag.String("work", ".bin/cache/browsertest", "scratch directory for the entry and the bundle")
	esbuild := flag.String("esbuild", ".bin/esbuild", "esbuild binary")
	shell := flag.String("shell", ".bin/chs/chrome-headless-shell", "Chrome headless shell binary")
	timeout := flag.Duration("timeout", 30*time.Second, "whole run")
	flag.Parse()

	code, err := run(*src, *work, *esbuild, *shell, *timeout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "browsertest:", err)
		os.Exit(2)
	}
	os.Exit(code)
}

func run(src, work, esbuild, shell string, timeout time.Duration) (int, error) {
	files, err := testFiles(src)
	if err != nil {
		return 0, err
	}
	if len(files) == 0 {
		return 0, fmt.Errorf("no *.browser-test.ts under %s", src)
	}
	if err := bundle(src, files, work, esbuild); err != nil {
		return 0, err
	}

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return 0, err
	}
	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			fmt.Fprint(w, page)
		case "/tests.js":
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			http.ServeFile(w, r, filepath.Join(work, "tests.js"))
		case "/tests.js.map":
			http.ServeFile(w, r, filepath.Join(work, "tests.js.map"))
		default:
			http.NotFound(w, r)
		}
	})
	srv := &http.Server{Handler: withCSP(mux), ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	bctx, bcancel := browser(shell, timeout)
	defer bcancel()

	pageErrs := &pageErrors{first: make(chan struct{})}
	if err := listenConsole(bctx, pageErrs); err != nil {
		return 0, err
	}

	start := time.Now()
	if err := chromedp.Do(bctx, chromedp.Navigate("http://"+ln.Addr().String()+"/")); err != nil {
		return 0, err
	}
	// Tests catch their own exceptions, so an uncaught one means the bundle
	// failed to load or a test leaked async work: stop waiting shortly after.
	pctx, pcancel := context.WithCancel(bctx)
	defer pcancel()
	go func() {
		select {
		case <-pageErrs.first:
			time.Sleep(200 * time.Millisecond)
			pcancel()
		case <-pctx.Done():
		}
	}()
	raw, err := chromedp.Run(pctx, chromedp.Poll[string](
		`document.documentElement.dataset.testResults ?? null`,
		chromedp.WithPollingInterval(10*time.Millisecond)))
	consoleErrs := pageErrs.list()
	if err != nil {
		if len(consoleErrs) > 0 {
			return 0, fmt.Errorf("no results; page errors:\n%s", strings.Join(consoleErrs, "\n"))
		}
		return 0, err
	}
	var results []result
	if err := json.Unmarshal([]byte(raw), &results); err != nil {
		return 0, fmt.Errorf("results: %w", err)
	}

	failed := 0
	for _, r := range results {
		if !r.OK {
			failed++
			fmt.Printf("FAIL %s\n  %s\n", r.Name, strings.ReplaceAll(strings.TrimSpace(r.Error), "\n", "\n  "))
		}
	}
	for _, e := range consoleErrs {
		fmt.Println("page error:", e)
	}
	fmt.Printf("browsertest: %d tests, %d failed, %d files (%s in the browser)\n",
		len(results), failed, len(files), time.Since(start).Round(time.Millisecond))
	if failed > 0 || len(consoleErrs) > 0 {
		return 1, nil
	}
	return 0, nil
}

// browser starts the headless shell; cancel stops it.
func browser(shell string, timeout time.Duration) (context.Context, context.CancelFunc) {
	opts := append(chromedp.DefaultExecAllocatorOptions[:],
		chromedp.ExecPath(shell),
		chromedp.Flag("no-sandbox", true), // toolboxes and containers have no user namespaces for Chrome's sandbox
	)
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	actx, acancel := chromedp.NewExecAllocator(ctx, opts...)
	bctx, bcancel := chromedp.NewContext(actx)
	return bctx, func() { bcancel(); acancel(); cancel() }
}

func testFiles(src string) ([]string, error) {
	var files []string
	err := filepath.WalkDir(src, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() && strings.HasSuffix(p, ".browser-test.ts") {
			files = append(files, p)
		}
		return nil
	})
	sort.Strings(files)
	return files, err
}

// bundle writes an entry that imports every test file and then runs the
// registry (src/testing/browser.ts), and bundles it with esbuild.
func bundle(src string, files []string, work, esbuild string) error {
	// Work and the imported files become absolute before Rel: -work may be a
	// temp dir outside the check-out while -src and the test paths are relative.
	work, err := filepath.Abs(work)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(work, 0o755); err != nil {
		return err
	}
	var b strings.Builder
	imp := func(target string) error {
		target, err := filepath.Abs(target)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(work, target)
		if err != nil {
			return err
		}
		fmt.Fprintf(&b, "import %q;\n", filepath.ToSlash(rel))
		return nil
	}
	for _, f := range files {
		if err := imp(f); err != nil {
			return err
		}
	}
	registry, err := filepath.Abs(filepath.Join(src, "testing", "browser.ts"))
	if err != nil {
		return err
	}
	registry, err = filepath.Rel(work, registry)
	if err != nil {
		return err
	}
	fmt.Fprintf(&b, "import { run } from %q;\nawait run();\n", filepath.ToSlash(registry))

	entry := filepath.Join(work, "entry.ts")
	if err := os.WriteFile(entry, []byte(b.String()), 0o644); err != nil {
		return err
	}
	cmd := exec.Command(esbuild, entry, "--bundle", "--format=esm", "--target=es2022", "--charset=utf8",
		"--sourcemap", "--log-level=warning", `--define:__APP_VERSION__="test"`,
		"--outfile="+filepath.Join(work, "tests.js"))
	cmd.Stdout, cmd.Stderr = os.Stdout, os.Stderr
	return cmd.Run()
}

// pageErrors collects uncaught exceptions and console.error of the page; the
// listener runs on chromedp's reader goroutine.
type pageErrors struct {
	mu    sync.Mutex
	errs  []string
	first chan struct{}
}

func (p *pageErrors) add(msg string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.errs) == 0 {
		close(p.first)
	}
	p.errs = append(p.errs, msg)
}

func (p *pageErrors) list() []string {
	p.mu.Lock()
	defer p.mu.Unlock()
	return slices.Clone(p.errs)
}

// listenConsole records page errors: a run with page errors fails even if
// every test passed.
func listenConsole(ctx context.Context, errs *pageErrors) error {
	return chromedp.Listen(ctx, func(ev any) {
		switch e := ev.(type) {
		case *runtime.EventExceptionThrown:
			msg := e.ExceptionDetails.Text
			if e.ExceptionDetails.Exception != nil {
				msg += " " + e.ExceptionDetails.Exception.Description
			}
			errs.add(msg)
		case *runtime.EventConsoleAPICalled:
			if e.Type == runtime.ConsoleAPICalledTypeError {
				var parts []string
				for _, a := range e.Args {
					parts = append(parts, strings.Trim(string(a.Value), `"`)+a.Description)
				}
				errs.add("console.error: " + strings.Join(parts, " "))
			}
		}
	})
}
