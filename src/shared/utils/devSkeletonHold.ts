/**
 * Development only: holds the app on its loading placeholders, which come and go too fast on localhost to look at. Set
 * `localStorage["debug:hold-skeleton"]` to `"page"` (each page's own skeleton) or `"route"` (`PageLoader`) and reload.
 */
export function devSkeletonHold(): "page" | "route" | null {
  if (!import.meta.env.DEV || import.meta.env.MODE === "test") return null;
  try {
    const hold = window.localStorage.getItem("debug:hold-skeleton");
    return hold === "page" || hold === "route" ? hold : null;
  } catch {
    return null;
  }
}
