// The page is a lazy chunk and its figures come a moment later, so each step watches the document for its element, and
// gives up after a few seconds: a page that no longer has it costs one step, not the tour.

/** Long enough for a lazy page on a slow phone, short enough not to feel stuck. */
export const TARGET_TIMEOUT_MS = 3000;

/** On the screen, not merely in the document: Transactions draws its desktop and phone layouts both and hides one. */
export function isShown(element: Element): boolean {
  // Anything under `display: none` has no boxes at all.
  return element.isConnected && element.getClientRects().length > 0;
}

/** The first element matching `selector` that is on the screen. */
export function findShown(selector: string, root: ParentNode = document): Element | null {
  for (const element of root.querySelectorAll(selector)) if (isShown(element)) return element;
  return null;
}

/**
 * The first shown element matching `selector`, or `null` after `timeoutMs`, or at once when `cancelled` says the tour
 * has moved on or closed.
 */
export function waitForTarget(selector: string, timeoutMs: number = TARGET_TIMEOUT_MS, cancelled: () => boolean = () => false): Promise<Element | null> {
  const found = findShown(selector);
  if (found) return Promise.resolve(found);

  return new Promise((resolve) => {
    let done = false;
    const finish = (element: Element | null) => {
      if (done) return;
      done = true;
      observer.disconnect();
      window.clearInterval(poll);
      window.clearTimeout(timer);
      resolve(element);
    };
    const check = () => {
      if (cancelled()) return finish(null);
      const element = findShown(selector);
      if (element) finish(element);
    };
    // The slow poll is for an element that was there all along and only becomes visible, through a class or a media query,
    // which no mutation of its own reports.
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class", "style", "hidden"] });
    const poll = window.setInterval(check, 150);
    const timer = window.setTimeout(() => finish(findShown(selector)), timeoutMs);
  });
}
