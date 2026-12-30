/** Less than this is a browser's own bar coming and going, not a keyboard. */
const KEYBOARD_MIN = 120;

/** The page's own height: a phone's keyboard lies over it and does not change it. */
const pageHeight = () => Math.max(document.documentElement.clientHeight, window.innerHeight);

/** The bottom edge of what shows, above the keyboard: for a list placed by hand under its field. */
export const seenBottom = () => pageHeight() - (parseFloat(document.documentElement.style.getPropertyValue("--keyboard")) || 0);

/** What a search must have under it while one types: about two rows of what it finds. */
const RESULTS_ROOM = 160;

const typedInto = () => {
  const field = document.activeElement;
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null;
};

/** What is typed into stays where it is; covered by the keyboard, it moves only as far as the keyboard's edge. */
const reveal = () => typedInto()?.scrollIntoView?.({ block: "nearest" });

const scrolls = (box: Element) => box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY);

/** Something is searched for: with less than `RESULTS_ROOM` under the search, it moves up by what is missing. */
function showResults() {
  const field = typedInto();
  if (field?.type !== "search" || !field.value) return;
  let box = field.parentElement;
  while (box && !scrolls(box)) box = box.parentElement;
  if (!box) return;
  const [at, page] = [field.getBoundingClientRect(), box.getBoundingClientRect()];
  const missing = RESULTS_ROOM - (Math.min(page.bottom, seenBottom()) - at.bottom);
  if (missing > 0) box.scrollTop += Math.min(missing, Math.max(at.top - page.top, 0));
}

/** Where everything around a box was scrolled to before the keyboard moved it. */
interface Before {
  field: Element;
  places: [Element, number][];
}

function placesAround(field: Element): Before {
  const places: Before["places"] = [];
  for (let box = field.parentElement; box; box = box.parentElement) places.push([box, box.scrollTop]);
  return { field, places };
}

/**
 * Keeps the page, the dialogs and the sheets above a phone's keyboard, which covers what is fixed to the screen without making
 * the page shorter; the keyboard gone, the page is back where it was, unless the reader scrolled it. The part of the screen that shows is written on `<html>` as `--screen-top` and `--keyboard` (0 without
 * one, styles/shape.css), and all that is pinned to the screen ends there. Called once, from App.tsx.
 */
export function installKeyboardRoom() {
  const seen = window.visualViewport;
  if (!seen) return;
  const root = document.documentElement;
  let written = "";
  let before: Before | null = null;

  const putBack = () => {
    // A box that has gone took its page or window with it: what is there now is something else.
    if (before?.field.isConnected) for (const [box, top] of before.places) if (box.scrollTop !== top) box.scrollTop = top;
    before = null;
  };

  const measure = () => {
    const page = pageHeight();
    // A page zoomed with two fingers shows a part of itself too: that is no keyboard.
    const open = seen.scale < 1.01 && page - seen.height > KEYBOARD_MIN;
    const top = open ? Math.max(0, Math.round(seen.offsetTop)) : 0;
    const covered = open ? Math.max(0, Math.round(page - seen.height - seen.offsetTop)) : 0;
    const now = `${top} ${covered}`;
    if (now === written) return;
    const was = root.hasAttribute("data-keyboard");
    written = now;
    root.toggleAttribute("data-keyboard", open);
    root.style.setProperty("--screen-top", `${top}px`);
    root.style.setProperty("--keyboard", `${covered}px`);
    // A list open under its field takes its new place.
    window.dispatchEvent(new Event("resize"));
    if (open && !was) {
      // The keyboard was put away and is back on the same box: no new focus told of it.
      const field = typedInto();
      if (field && before?.field !== field) before = placesAround(field);
      requestAnimationFrame(reveal);
    }
    if (!open && was) requestAnimationFrame(putBack);
  };

  seen.addEventListener("resize", measure);
  seen.addEventListener("scroll", measure);
  document.addEventListener("focusin", () => {
    // From one box to the next with the keyboard still up.
    if (root.hasAttribute("data-keyboard")) requestAnimationFrame(reveal);
    else {
      const field = typedInto();
      before = field && placesAround(field);
    }
  });
  document.addEventListener("input", () => root.hasAttribute("data-keyboard") && requestAnimationFrame(showResults));
  // Scrolled by hand: where the reader went is where the page stays.
  document.addEventListener("touchmove", () => (before = null), { passive: true });
}
