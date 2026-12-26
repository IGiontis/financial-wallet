/**
 * How a page arrives when the route changes (MainLayout): from half seen and a hair above, fast enough not to read as lag.
 * Under reduced motion it only fades. Moved by `top`, not `transform`: a transformed ancestor would carry anything fixed
 * on the page (a strip, a sheet) along with it.
 */
export const PAGE_ENTER_MS = 120;

export function pageEnterFrames(reduced: boolean): Keyframe[] {
  return reduced
    ? [{ opacity: 0.5 }, { opacity: 1 }]
    : [
        { opacity: 0.5, top: "-0.25rem" },
        { opacity: 1, top: "0" },
      ];
}
