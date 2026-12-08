/**
 * A double-click on a dialog's button must not reach the page under it.
 *
 * The first click of a double-click deletes or saves, the dialog goes, and the
 * second click — a fraction of a second later — lands on whatever is now under
 * the pointer: in a list, the row below the one just deleted, which opens
 * (R12). So for a moment after a dialog leaves the page, a click on anything
 * that was already there is dropped. A dialog that arrives in that moment (the
 * view handing over to its delete confirm) is clicked as normal.
 *
 * Reactstrap puts every dialog in a `<div>` of its own straight under `<body>`
 * and takes that `<div>` away when it closes, so watching `<body>`'s children
 * sees every dialog come and go without touching the page's own tree. React
 * empties that `<div>` before Reactstrap removes it, so what was inside can't
 * be read on the way out: a `<div>` is known to be a dialog from a click inside
 * it, and the last dialog closing also takes `modal-open` off `<body>`.
 */

/** Longer than a double-click (Windows allows 500ms), shorter than a person reaching for the next row. */
export const CLICK_GUARD_MS = 500;

/**
 * The decision on its own, so it can be tested without a page: drop the click
 * while the guard is up, unless it is inside a dialog that came after the last
 * one left.
 */
export function dropsClick(now: number, closedAt: number, clickedDialogOpenedAt: number | undefined): boolean {
  if (now - closedAt >= CLICK_GUARD_MS) return false;
  return clickedDialogOpenedAt === undefined || clickedDialogOpenedAt < closedAt;
}

let installed = false;

/** Called once, from App.tsx, before anything renders. */
export function installDialogClickGuard() {
  if (installed || typeof document === "undefined" || typeof MutationObserver === "undefined") return;
  installed = true;
  const body = document.body;
  const openedAt = new WeakMap<Node, number>();
  const dialogs = new WeakSet<Node>();
  let closedAt = -Infinity;
  let modalOpen = body.classList.contains("modal-open");

  new MutationObserver((records) => {
    const now = performance.now();
    for (const record of records) {
      if (record.type === "attributes") {
        const open = body.classList.contains("modal-open");
        if (modalOpen && !open) closedAt = now;
        modalOpen = open;
        continue;
      }
      record.addedNodes.forEach((node) => openedAt.set(node, now));
      record.removedNodes.forEach((node) => {
        if (dialogs.has(node)) closedAt = now;
      });
    }
  }).observe(body, { childList: true, attributes: true, attributeFilter: ["class"] });

  // The press is dropped as well as the click: a second press selects the word under the pointer.
  const guard = (event: MouseEvent) => {
    const target = event.target;
    if (!(target instanceof Node)) return;
    let top: Node | null = target;
    while (top && top.parentNode !== body) top = top.parentNode;
    const inDialog = top instanceof HTMLElement && !!top.querySelector(".modal");
    if (dropsClick(performance.now(), closedAt, inDialog ? openedAt.get(top!) ?? -Infinity : undefined)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    // Clicked inside a dialog: when this `<div>` goes, the guard goes up.
    if (inDialog && event.type === "click") dialogs.add(top!);
  };
  document.addEventListener("mousedown", guard, true);
  document.addEventListener("click", guard, true);
}
