/**
 * Development only: hold the app on its loading placeholders, to look at them.
 *
 * In the demo and on localhost the data comes at once, so a page's skeleton is
 * never on screen long enough to compare with the page it stands in for (R52).
 * Set `localStorage["debug:hold-skeleton"]` to `"page"` (every page stays on its
 * own skeleton, `usePageLoad`) or `"route"` (the frame shows the route's
 * placeholder, `PageLoader`), and reload; remove it to let go. A production
 * build never reads it: `import.meta.env.DEV` is false there and the check is
 * dropped from the bundle.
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
