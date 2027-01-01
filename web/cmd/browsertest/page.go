package main

// The page check: `browsertest page [flags] PAGE...` loads each PAGE (an HTML
// file, static/index.html in the gate, broken copies in checks/static/) with
// the app bundle and the static files beside it, in the headless shell, under
// the release CSP (releaseCSP, served as a header), and reports every way the
// page failed to come up:
//
//   - the page does not carry the release CSP in its own <meta>, or carries
//     another policy: the header holds in the check, but the file is what
//     ships;
//   - an uncaught exception, console.error or a browser log error: a BindError
//     from connect or from the first render, a CSP violation, a file that did
//     not load;
//   - the bundle did not run (main.ts marks <html data-app-version>);
//   - the first render never completed (main.ts marks <html data-app-ready>
//     after it; the check waits up to -ready);
//   - an error shortly after the first render: after ready the check keeps
//     listening until the page has sent no event for -quiet (at most
//     -quiet-max), so a timer or a promise the render queued gets its turn;
//   - an element still carries data-cloak after the first render;
//   - an element carries data-missing: its catalog key is not in the catalog;
//   - a data-t or data-t-* key inside a <template> is not in the catalog
//     (-catalog): no row may render it, so bind would never mark it.
//
// Each problem is one line "PAGE: problem" (negcheck matches them by page).
// Exit status 1 if any page has a problem, 2 on setup errors.
//
// The bundle is built here, from -entry, into a fresh directory under -work:
// the check needs no `build` before it and does not race the gate's build.
// A file the page asks for is served from the page's own directory when it is
// there, else from -static (a negative example can bring its own script);
// sw.js is a stand-in empty worker, so the page's service worker
// registration runs (and must not fail) on every checked page.

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/chromedp/cdproto/log"
	"github.com/chromedp/cdproto/runtime"
	"github.com/chromedp/chromedp"
)

// pageVersion is the build version of the checked bundle; the page proves the
// bundle ran by carrying it in <html data-app-version>.
const pageVersion = "page-check"

// ranProbe: did the bundle run at all? Module scripts have run by the load event.
const ranProbe = `document.documentElement.dataset.appVersion === ` + "`" + pageVersion + "`"

// readyProbe: the first render is done (src/main.ts).
const readyProbe = `document.documentElement.hasAttribute("data-app-ready")`

// settleProbe resolves one macrotask later. Each round of the quiet period
// runs it: a round trip, so events the page sent before it reach the listener.
const settleProbe = `new Promise((resolve) => setTimeout(() => resolve(true), 0))`

// pageProbe runs last: what the page and its first render left behind. %s are
// the release CSP and the catalog keys, both as JSON.
const pageProbe = `(() => {
  const release = %s;
  const catalog = new Set(%s);
  const out = [];
  const name = (el) => "<" + el.localName + (el.id ? "#" + el.id : "") + ">";
  const metas = document.querySelectorAll('meta[http-equiv="content-security-policy" i]');
  if (metas.length === 0) {
    out.push("has no Content-Security-Policy meta: the page must carry the release CSP itself");
  }
  for (const m of metas) {
    if (m.content !== release) {
      out.push("Content-Security-Policy meta differs from the release CSP: " + JSON.stringify(m.content));
    }
  }
  for (const el of document.querySelectorAll("[data-cloak]")) {
    out.push("data-cloak left on " + name(el) + ": the first render did not happen");
  }
  for (const el of document.querySelectorAll("[data-missing]")) {
    out.push("data-missing=" + JSON.stringify(el.getAttribute("data-missing")) + " on " + name(el) + ": not in the catalog");
  }
  // Template contents are not part of the document: walk them by hand, nested ones too.
  const walk = (parent, inTemplate) => {
    for (const el of parent.children) {
      if (inTemplate) {
        for (const a of el.attributes) {
          if ((a.name === "data-t" || a.name.startsWith("data-t-")) && !catalog.has(a.value)) {
            out.push(a.name + "=" + JSON.stringify(a.value) + " in a <template>: not in the catalog (on " + name(el) + ")");
          }
        }
      }
      walk(el, inTemplate);
      if (el instanceof HTMLTemplateElement) {
        walk(el.content, true);
      }
    }
  };
  walk(document, false);
  return out;
})()`

func pageMain(args []string) int {
	fs := flag.NewFlagSet("browsertest page", flag.ExitOnError)
	static := fs.String("static", "static", "directory with the files the page loads beside the bundle (styles, icons)")
	entry := fs.String("entry", "src/main.ts", "bundle entry point, served as app.js")
	catalog := fs.String("catalog", "src/i18n/ru.json", "the catalog (flat JSON key → text) the keys inside templates are checked against")
	work := fs.String("work", ".bin/cache/pagecheck", "scratch directory; each run bundles into its own subdirectory")
	esbuild := fs.String("esbuild", ".bin/esbuild", "esbuild binary")
	shell := fs.String("shell", ".bin/chs/chrome-headless-shell", "Chrome headless shell binary")
	ready := fs.Duration("ready", time.Second, "how long a page that runs the bundle may take to mark <html data-app-ready> after load (the app page takes well under 30 ms; a never-ready example waits all of it)")
	quiet := fs.Duration("quiet", 200*time.Millisecond, "after ready, how long the page must send no console, log or exception event before its problems are read")
	quietMax := fs.Duration("quiet-max", time.Second, "the longest the quiet period may last for a page that keeps sending events")
	timeout := fs.Duration("timeout", 30*time.Second, "whole run")
	_ = fs.Parse(args)
	pages := fs.Args()
	if len(pages) == 0 {
		fmt.Fprintln(os.Stderr, "browsertest page: no pages given")
		return 2
	}

	keys, err := catalogKeys(*catalog)
	if err != nil {
		fmt.Fprintln(os.Stderr, "browsertest page:", err)
		return 2
	}
	probe, err := pageProbeFor(keys)
	if err != nil {
		fmt.Fprintln(os.Stderr, "browsertest page:", err)
		return 2
	}
	problems, err := checkPages(pages, *static, *entry, *work, *esbuild, *shell, probe, *ready, *quiet, *quietMax, *timeout)
	if err != nil {
		fmt.Fprintln(os.Stderr, "browsertest page:", err)
		return 2
	}
	bad := 0
	for i, page := range pages {
		if len(problems[i]) > 0 {
			bad++
		}
		for _, p := range problems[i] {
			fmt.Printf("%s: %s\n", page, p)
		}
	}
	fmt.Printf("browsertest page: %d pages, %d with problems\n", len(pages), bad)
	if bad > 0 {
		return 1
	}
	return 0
}

// catalogKeys reads the keys of the catalog file.
func catalogKeys(file string) ([]string, error) {
	raw, err := os.ReadFile(file)
	if err != nil {
		return nil, err
	}
	var messages map[string]string
	if err := json.Unmarshal(raw, &messages); err != nil {
		return nil, fmt.Errorf("%s: %w", file, err)
	}
	keys := make([]string, 0, len(messages))
	for k := range messages {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	return keys, nil
}

func pageProbeFor(keys []string) (string, error) {
	csp, err := json.Marshal(releaseCSP)
	if err != nil {
		return "", err
	}
	list, err := json.Marshal(keys)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf(pageProbe, csp, list), nil
}

func checkPages(pages []string, static, entry, work, esbuild, shell, probe string, ready, quiet, quietMax, timeout time.Duration) ([][]string, error) {
	if err := os.MkdirAll(work, 0o755); err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp(work, "run-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	cmd := exec.Command(esbuild, entry, "--bundle", "--minify", "--format=esm", "--target=es2022",
		"--charset=utf8", "--sourcemap", "--log-level=warning",
		`--define:__APP_VERSION__="`+pageVersion+`"`, "--outfile="+filepath.Join(dir, "app.js"))
	cmd.Stdout, cmd.Stderr = os.Stderr, os.Stderr
	if err := cmd.Run(); err != nil {
		return nil, fmt.Errorf("esbuild: %w", err)
	}

	// Page i is served at /p/i/: its own HTML at /p/i/, the bundle at
	// /p/i/app.js, any other file from the page's directory if it is there,
	// else from the static directory.
	files := http.FileServer(http.Dir(static))
	mux := http.NewServeMux()
	mux.HandleFunc("/p/{i}/{file...}", func(w http.ResponseWriter, r *http.Request) {
		var i int
		if _, err := fmt.Sscan(r.PathValue("i"), &i); err != nil || i < 0 || i >= len(pages) {
			http.NotFound(w, r)
			return
		}
		switch file := r.PathValue("file"); file {
		case "", "index.html":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			http.ServeFile(w, r, pages[i])
		case "app.js", "app.js.map":
			http.ServeFile(w, r, filepath.Join(dir, file))
		case "sw.js":
			// A stand-in worker: the page registers sw.js after its first
			// render, and that path must not fail here. The real worker,
			// the offline start and the update are not checked by this step.
			w.Header().Set("Content-Type", "text/javascript; charset=utf-8")
			_, _ = w.Write([]byte("// page check: an empty service worker\n"))
		default:
			r.URL.Path = "/" + file
			own := http.Dir(filepath.Dir(pages[i]))
			if f, err := own.Open(r.URL.Path); err == nil {
				st, err := f.Stat()
				_ = f.Close()
				if err == nil && !st.IsDir() {
					http.FileServer(own).ServeHTTP(w, r)
					return
				}
			}
			files.ServeHTTP(w, r)
		}
	})
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	srv := &http.Server{Handler: withCSP(mux), ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = srv.Serve(ln) }()
	defer srv.Close()

	bctx, bcancel := browser(shell, timeout)
	defer bcancel()
	if err := chromedp.Do(bctx); err != nil { // start the browser once, before the tabs
		return nil, err
	}

	problems := make([][]string, len(pages))
	errs := make([]error, len(pages))
	var wg sync.WaitGroup
	for i := range pages {
		wg.Go(func() {
			problems[i], errs[i] = checkPage(bctx, fmt.Sprintf("http://%s/p/%d/", ln.Addr(), i), probe, ready, quiet, quietMax)
		})
	}
	wg.Wait()
	for i, err := range errs {
		if err != nil {
			return nil, fmt.Errorf("%s: %w", pages[i], err)
		}
	}
	return problems, nil
}

// checkPage loads one page in a tab of its own and returns its problems. The
// tab has a browser context of its own too: its own storage and Web Locks, so
// the pages checked side by side neither share the app's database nor wait
// for each other's writer lock.
func checkPage(bctx context.Context, url, probe string, ready, quiet, quietMax time.Duration) ([]string, error) {
	tctx, cancel := chromedp.NewContext(bctx, chromedp.WithNewBrowserContext())
	defer cancel()
	var mu sync.Mutex
	var problems []string
	var last time.Time // the last console, log or exception event, any level
	heard := func() {
		mu.Lock()
		defer mu.Unlock()
		last = time.Now()
	}
	lastEvent := func() time.Time {
		mu.Lock()
		defer mu.Unlock()
		return last
	}
	add := func(p string) {
		mu.Lock()
		defer mu.Unlock()
		problems = append(problems, oneLine(p))
	}
	// thrown closes on the first uncaught exception: the page is broken, and
	// waiting for it to become ready would only spend the deadline.
	thrown := make(chan struct{})
	var once sync.Once
	err := chromedp.Listen(tctx, func(ev any) {
		switch ev.(type) {
		case *runtime.EventExceptionThrown, *runtime.EventConsoleAPICalled, *log.EventEntryAdded:
			heard()
		}
		switch e := ev.(type) {
		case *runtime.EventExceptionThrown:
			msg := e.ExceptionDetails.Text
			if e.ExceptionDetails.Exception != nil {
				// The first line: the error and its message, without the stack.
				first, _, _ := strings.Cut(e.ExceptionDetails.Exception.Description, "\n")
				msg += " " + first
			}
			add("uncaught: " + msg)
			once.Do(func() { close(thrown) })
		case *runtime.EventConsoleAPICalled:
			if e.Type == runtime.ConsoleAPICalledTypeError {
				var parts []string
				for _, a := range e.Args {
					parts = append(parts, strings.Trim(string(a.Value), `"`)+a.Description)
				}
				add("console.error: " + strings.Join(parts, " "))
			}
		case *log.EventEntryAdded:
			if e.Entry.Level == log.EntryLevelError {
				src := e.Entry.URL
				if src != "" {
					src = " (" + src + ")"
				}
				add(fmt.Sprintf("browser %s error: %s%s", e.Entry.Source, e.Entry.Text, src))
			}
		}
	})
	if err != nil {
		return nil, err
	}
	// Navigate waits for the load event; module scripts have run by then, but
	// their top-level await (the first render) may still be pending.
	if err := chromedp.Do(tctx, chromedp.Navigate(url)); err != nil {
		return nil, err
	}
	ran, err := chromedp.Run(tctx, chromedp.Evaluate[bool](ranProbe))
	if err != nil {
		return nil, err
	}
	if !ran {
		add("the bundle did not run: <html> has no data-app-version")
	} else if msg, err := waitReady(tctx, thrown, ready); err != nil {
		return nil, err
	} else if msg != "" {
		add(msg)
	}
	if err := waitQuiet(tctx, lastEvent, quiet, quietMax); err != nil {
		return nil, err
	}
	left, err := chromedp.Run(tctx, chromedp.Evaluate[[]string](probe))
	if err != nil {
		return nil, err
	}
	mu.Lock()
	defer mu.Unlock()
	return append(problems, left...), nil
}

// waitReady waits until the page marks <html data-app-ready>, at most ready,
// and stops early, after a short grace, once the page threw. It returns the
// problem to report, or "" when the page became ready.
func waitReady(tctx context.Context, thrown <-chan struct{}, ready time.Duration) (string, error) {
	wctx, wcancel := context.WithCancel(tctx)
	defer wcancel()
	gaveUp := make(chan struct{})
	go func() {
		select {
		case <-thrown:
			select {
			case <-time.After(200 * time.Millisecond):
				close(gaveUp)
				wcancel()
			case <-wctx.Done():
			}
		case <-wctx.Done():
		}
	}()
	_, err := chromedp.Run(wctx, chromedp.Poll[bool](readyProbe,
		chromedp.WithPollingInterval(10*time.Millisecond), chromedp.WithPollingTimeout(ready)))
	switch {
	case err == nil:
		return "", nil
	case errors.Is(err, chromedp.ErrPollingTimeout):
		return fmt.Sprintf("never ready: <html> has no data-app-ready %s after load", ready), nil
	case tctx.Err() == nil && isClosed(gaveUp):
		return "never ready: <html> has no data-app-ready, and the page threw", nil
	default:
		return "", err
	}
}

// waitQuiet is the quiet period after ready: it returns once the page has
// sent no event (lastEvent) for quiet, counted from the start of the period at
// the earliest, or once the period has lasted quietMax. Each round is a round
// trip to the page, so an event sent before the round started has reached the
// listener when the round is judged.
func waitQuiet(tctx context.Context, lastEvent func() time.Time, quiet, quietMax time.Duration) error {
	const step = 20 * time.Millisecond
	start := time.Now()
	for {
		at := time.Now()
		if _, err := chromedp.Run(tctx, chromedp.Evaluate[bool](settleProbe, chromedp.EvalAwaitPromise)); err != nil {
			return err
		}
		since := start
		if last := lastEvent(); last.After(since) {
			since = last
		}
		if at.Sub(since) >= quiet || at.Sub(start) >= quietMax {
			return nil
		}
		time.Sleep(step)
	}
}

func isClosed(ch <-chan struct{}) bool {
	select {
	case <-ch:
		return true
	default:
		return false
	}
}

// oneLine keeps a problem on one output line: negcheck reads them by line.
func oneLine(s string) string {
	return strings.Join(strings.Fields(s), " ")
}
