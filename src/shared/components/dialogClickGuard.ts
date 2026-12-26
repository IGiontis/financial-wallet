/**
 * The second click of a double-click on a dialog's button would land on the page under it: for a moment after a dialog leaves,
 * a click on anything already there is dropped. Reactstrap gives each dialog a `<div>` under `<body>` but React empties it
 * first, so it is known only from a click inside it, or from the last one closing taking `modal-open` off `<body>`.
 */

/** Longer than a double-click (Windows allows 500ms), shorter than a person reaching for the next row. */
export const CLICK_GUARD_MS = 500;

/** Drops the click while the guard is up, unless it is inside a dialog that came after the last one left. */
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
