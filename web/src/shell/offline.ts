// Registers the service worker (src/sw/sw.ts, built as sw.js beside the
// page): it lets the app installed on the Home Screen of an iPhone start
// with no network. Not registered:
// - in the Android shell: the bundle is already in the APK, and the shell
//   wants no second copy of the code in the browser's data. The shell is
//   detected by its asset host until there is a bridge to ask;
// - outside a secure context (plain HTTP on the LAN): there is no API;
// - where the API getter is missing or throws (storage denied).
// A failure is a warning, not an error: the app still works online, and the
// support report carries the worker's state.
//
// The update is explicit: a new build waits until every window of the app is
// closed (see sw.ts). On return to the app the page asks for an update check,
// so a phone that is never restarted still finds a new build.

const ANDROID_SHELL_HOST = "appassets.androidplatform.net";

function containerOf(win: Window): ServiceWorkerContainer | null {
  try {
    return "serviceWorker" in win.navigator ? win.navigator.serviceWorker : null;
  } catch {
    // Firefox throws SecurityError from the getter when storage is denied.
    return null;
  }
}

function warn(reason: unknown): void {
  console.warn("service worker:", reason);
}

// Whether the page runs in the Android shell, by its asset host.
export function isAndroidShell(hostname: string): boolean {
  return hostname === ANDROID_SHELL_HOST;
}

// Whether the page registers the worker, by the page's host and context.
export function shouldRegister(hostname: string, secure: boolean): boolean {
  return secure && !isAndroidShell(hostname);
}

export function startOffline(win: Window): void {
  if (!shouldRegister(win.location.hostname, win.isSecureContext)) {
    return;
  }
  const container = containerOf(win);
  if (container === null) {
    return;
  }
  container.register("sw.js", { updateViaCache: "none" }).then((reg) => {
    win.document.addEventListener("visibilitychange", () => {
      if (win.document.visibilityState === "visible") {
        reg.update().catch(warn);
      }
    });
  }, warn);
}
