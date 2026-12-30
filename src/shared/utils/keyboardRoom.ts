/** Less than this is a browser's own bar coming and going, not a keyboard. */
const KEYBOARD_MIN = 120;

/** The page's own height: a phone's keyboard lies over it and does not change it. */
const pageHeight = () => Math.max(document.documentElement.clientHeight, window.innerHeight);

/** The bottom edge of what shows, above the keyboard: for a list placed by hand under its field. */
export const seenBottom = () => pageHeight() - (parseFloat(document.documentElement.style.getPropertyValue("--keyboard")) || 0);

/** What is typed into stays in sight; a search goes to the top of its page or window, so that what it finds shows under it. */
function reveal() {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) return;
  field.scrollIntoView?.({ block: field.type === "search" ? "start" : "nearest" });
}

/**
 * Keeps the page, the dialogs and the sheets above a phone's keyboard, which covers what is fixed to the screen without making
 * the page shorter. The part of the screen that shows is written on `<html>` as `--screen-top` and `--keyboard` (0 without
 * one, styles/shape.css), and all that is pinned to the screen ends there. Called once, from App.tsx.
 */
export function installKeyboardRoom() {
  const seen = window.visualViewport;
  if (!seen) return;
  const root = document.documentElement;
  let written = "";

  const measure = () => {
    const page = pageHeight();
    // A page zoomed with two fingers shows a part of itself too: that is no keyboard.
    const open = seen.scale < 1.01 && page - seen.height > KEYBOARD_MIN;
    const top = open ? Math.max(0, Math.round(seen.offsetTop)) : 0;
    const covered = open ? Math.max(0, Math.round(page - seen.height - seen.offsetTop)) : 0;
    const now = `${top} ${covered}`;
    if (now === written) return;
    const opening = open && !root.hasAttribute("data-keyboard");
    written = now;
    root.toggleAttribute("data-keyboard", open);
    root.style.setProperty("--screen-top", `${top}px`);
    root.style.setProperty("--keyboard", `${covered}px`);
    // A list open under its field takes its new place.
    window.dispatchEvent(new Event("resize"));
    if (opening) requestAnimationFrame(reveal);
  };

  seen.addEventListener("resize", measure);
  seen.addEventListener("scroll", measure);
  // From one box to the next with the keyboard still up.
  document.addEventListener("focusin", () => root.hasAttribute("data-keyboard") && requestAnimationFrame(reveal));
}
