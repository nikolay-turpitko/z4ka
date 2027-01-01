// Snapshot of the environment for a support report: what the app runs on and
// in what state, never what the master keeps in it. Each field answers «why
// does it not work» (mode, storage, service worker, permissions); a field is
// added on purpose, and the tests pin the set of keys. A probe that fails or
// is missing gives null or "unsupported": the snapshot itself never throws,
// it is taken when something has already gone wrong.

export type Permission = "granted" | "denied" | "prompt" | "unsupported";

export type Env = {
  readonly version: string;
  /** ISO time of the snapshot. */
  readonly at: string;
  readonly userAgent: string;
  readonly language: string;
  /** The first matching display-mode: fullscreen, standalone, minimal-ui, browser; "unknown" if none. */
  readonly displayMode: string;
  /** navigator.standalone: WebKit only (the Home Screen web app on iPhone), null elsewhere. */
  readonly iosStandalone: boolean | null;
  readonly online: boolean;
  readonly secureContext: boolean;
  readonly storage: {
    readonly persisted: boolean | null;
    readonly usage: number | null;
    readonly quota: number | null;
  };
  /** Whether a service worker controls the page; "unsupported" without the API. */
  readonly serviceWorker: "controlled" | "none" | "unsupported";
  readonly permissions: { readonly camera: Permission; readonly notifications: Permission };
};

// What the snapshot reads; browserSources() gives the real ones, a test its own.
export type EnvSources = {
  readonly now: () => number;
  readonly userAgent: string;
  readonly language: string;
  readonly displayMode: (mode: string) => boolean;
  readonly iosStandalone: boolean | null;
  readonly online: boolean;
  readonly secureContext: boolean;
  readonly persisted: (() => Promise<boolean>) | null;
  readonly estimate: (() => Promise<{ readonly usage?: number; readonly quota?: number }>) | null;
  readonly serviceWorker: "controlled" | "none" | "unsupported";
  readonly permission: ((name: "camera" | "notifications") => Promise<string>) | null;
};

const displayModes = ["fullscreen", "standalone", "minimal-ui", "browser"] as const;

async function orNull<T>(probe: (() => Promise<T>) | null): Promise<T | null> {
  if (probe === null) {
    return null;
  }
  try {
    return await probe();
  } catch {
    return null;
  }
}

function permissionOf(state: string | null): Permission {
  switch (state) {
    case "granted":
    case "denied":
    case "prompt":
      return state;
    default:
      return "unsupported";
  }
}

function sizeOf(n: number | undefined): number | null {
  return n === undefined || !Number.isFinite(n) ? null : n;
}

export async function envSnapshot(version: string, src: EnvSources): Promise<Env> {
  const ask = src.permission;
  const permission = async (name: "camera" | "notifications"): Promise<Permission> =>
    permissionOf(await orNull(ask === null ? null : () => ask(name)));
  const [persisted, estimate, camera, notifications] = await Promise.all([
    orNull(src.persisted),
    orNull(src.estimate),
    permission("camera"),
    permission("notifications"),
  ]);
  return {
    version,
    at: new Date(src.now()).toISOString(),
    userAgent: src.userAgent,
    language: src.language,
    displayMode: displayModes.find((m) => src.displayMode(m)) ?? "unknown",
    iosStandalone: src.iosStandalone,
    online: src.online,
    secureContext: src.secureContext,
    storage: {
      persisted,
      usage: sizeOf(estimate?.usage),
      quota: sizeOf(estimate?.quota),
    },
    serviceWorker: src.serviceWorker,
    permissions: { camera, notifications },
  };
}

export function browserSources(): EnvSources {
  const storage = "storage" in navigator ? navigator.storage : null;
  const permissions = "permissions" in navigator ? navigator.permissions : null;
  const standalone: unknown = Reflect.get(navigator, "standalone");
  let serviceWorker: EnvSources["serviceWorker"] = "unsupported";
  try {
    if ("serviceWorker" in navigator) {
      serviceWorker = navigator.serviceWorker.controller === null ? "none" : "controlled";
    }
  } catch {
    // Firefox throws SecurityError from the getter when storage is denied.
  }
  return {
    now: () => Date.now(),
    userAgent: navigator.userAgent,
    language: navigator.language,
    displayMode: (mode) => matchMedia(`(display-mode: ${mode})`).matches,
    iosStandalone: typeof standalone === "boolean" ? standalone : null,
    online: navigator.onLine,
    secureContext: isSecureContext,
    persisted: storage === null ? null : () => storage.persisted(),
    estimate: storage === null ? null : () => storage.estimate(),
    serviceWorker,
    permission:
      permissions === null ? null : async (name) => (await permissions.query({ name })).state,
  };
}
