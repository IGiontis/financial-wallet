/**
 * How a page arrives each time the route changes (MainLayout): it lights up,
 * from half seen and a hair above, in about a tenth of a second (R56, owner's
 * «Β», 2026-12-14) — a 220ms fade in from nothing read as the app lagging.
 * For anyone whose device asks for less motion it only fades, in place — a
 * change of opacity is not motion, and the owner's laptop asks for less motion
 * while he still wants to see the page arrive.
 *
 * Moved by `top` on a relatively placed box rather than by `transform`: a
 * transformed ancestor would carry anything fixed on the page (a strip, a
 * sheet) along with it.
 */
export const PAGE_ENTER_MS = 120;

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

export function pageEnterFrames(reduced: boolean): Keyframe[] {
  return reduced
    ? [{ opacity: 0.5 }, { opacity: 1 }]
    : [
        { opacity: 0.5, top: "-0.25rem" },
        { opacity: 1, top: "0" },
      ];
}

/** Whether this device asks for less motion; false where it cannot be asked. */
export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.(REDUCED_MOTION_QUERY).matches;
}
