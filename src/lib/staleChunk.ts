/**
 * A deploy renames the hashed route files and the server stops serving the old ones, so a page open since before it
 * fails on the next screen it imports: load the page again. Netlify answers a missing file with a 404
 * (`public/_redirects`); when the app's own first file is the one that fails, the script in `index.html` takes over.
 */

/** Marks that a reload has already been spent on this, so a genuine failure cannot loop. */
export const RELOAD_KEY = "myfiwallet:stale-chunk-reload";

/**
 * How long a reload counts as "just tried": long enough for a load and a first navigation. A second failure inside it
 * means reloading is not the answer, and the error surfaces.
 */
export const RELOAD_GUARD_MS = 30_000;

// What browsers call it. Chrome and Firefox say the import failed, Safari says
// the module script failed, and Vite's own preloader raises the CSS one itself.
const SIGNS = [
  "failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "importing a module script failed",
  "unable to preload css",
  "expected a javascript module script",
  "failed to load module script",
];

export function isStaleChunkError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  const text = message.toLowerCase();
  return SIGNS.some((sign) => text.includes(sign));
}

export interface ReloadDeps {
  storage: Pick<Storage, "getItem" | "setItem">;
  now: () => number;
  reload: () => void;
}

/** Reloads onto the current build, at most once per guard window. Returns whether it did, so a caller can show the error instead. */
export function reloadForNewVersion({ storage, now, reload }: ReloadDeps): boolean {
  const at = now();
  let previous = 0;
  try {
    previous = Number(storage.getItem(RELOAD_KEY) ?? 0);
  } catch {
    // Private mode, or storage turned off. A reload with no memory of the last
    // one could loop, so treat an unreadable flag as "just tried".
    return false;
  }
  if (Number.isFinite(previous) && previous > 0 && at - previous < RELOAD_GUARD_MS) return false;

  try {
    storage.setItem(RELOAD_KEY, String(at));
  } catch {
    return false;
  }
  reload();
  return true;
}

/**
 * Vite dispatches a cancelable `vite:preloadError` for every failed dynamic import, stylesheets included, before
 * rethrowing. Cancelling keeps the error out of the console on the way to the reload.
 */
export function installStaleChunkRecovery(deps: ReloadDeps = { storage: sessionStorage, now: Date.now, reload: () => window.location.reload() }): () => void {
  const onPreloadError = (event: Event) => {
    if (reloadForNewVersion(deps)) event.preventDefault();
  };
  window.addEventListener("vite:preloadError", onPreloadError);
  return () => window.removeEventListener("vite:preloadError", onPreloadError);
}
