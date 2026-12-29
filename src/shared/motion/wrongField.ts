import { motionEffectsOn } from "../hooks/useMotionEffects";

/** A field marked wrong, or the red line under a question that has no field of its own. */
const WRONG = '.is-invalid, [aria-invalid="true"], .invalid-feedback.d-block';
const FOCUSABLE = 'input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex="0"]';
/** When to look, ms after the press: a form checks its answers in the background, and draws the red a moment later. */
const LOOKS = [0, 80, 200, 400];

const shown = (el: Element) => (typeof el.checkVisibility === "function" ? el.checkVisibility() : true);

/** «No»: of a wrong field, or a window that does not close. Small and short, so it plays where the device asks for less motion too; «Κινούμενα εφέ: Όχι» stops it. */
export function shake(el: Element) {
  if (!motionEffectsOn() || typeof el.animate !== "function") return;
  const at = (x: number) => ({ transform: `translateX(${x}px)` });
  el.animate([at(0), at(-6), at(5), at(-3), at(2), at(0)], { duration: 320, easing: "ease-out" });
}

/** What shakes: the marked fields, and for a red line the question above it — unless that is a button, or shakes already. */
function whatShakes(marks: HTMLElement[]) {
  const out: HTMLElement[] = [];
  for (const mark of marks) {
    const above = mark.previousElementSibling;
    const box = mark.matches(".invalid-feedback") && above instanceof HTMLElement && !(above.matches("button") && !marks.includes(above)) ? above : mark;
    if (!out.some((el) => el.contains(box) || box.contains(el))) out.push(box);
  }
  return out;
}

/** A window or a form is searched whole. A form that is only a part of its page: the nearest box around the button with something wrong in it. */
function marksFor(button: Element, root: Element) {
  const marks = (box: Element) => [...box.querySelectorAll<HTMLElement>(WRONG)].filter(shown);
  if (root.matches(".modal-content, form")) return marks(root);
  for (let box = button.parentElement; box && box !== root; box = box.parentElement) {
    const found = marks(box);
    if (found.length > 0) return found;
  }
  return [];
}

/**
 * After a button that saves, moves on or deletes: if the form refused, every wrong field gives a small shake and the first one
 * takes the focus, at every press. Nothing happens where nothing is marked wrong, or once the reader is already in a field.
 * `ActionButton` calls it, so a form adds nothing of its own.
 */
export function showWhatIsWrong(button: Element) {
  const root = button.closest(".modal-content") ?? button.closest("form") ?? button.closest("main") ?? document.body;
  const movedOn = new AbortController();
  let focusing = false;
  for (const event of ["focusin", "input"]) root.addEventListener(event, () => !focusing && movedOn.abort(), { signal: movedOn.signal });
  const shaken: HTMLElement[] = [];
  const look = ([wait, ...later]: number[], waited = 0) => {
    setTimeout(() => {
      if (!root.isConnected || movedOn.signal.aborted) return;
      const wrong = whatShakes(marksFor(button, root));
      const fresh = wrong.filter((el) => !shaken.some((was) => was.contains(el) || el.contains(was)));
      if (fresh.length > 0) {
        fresh.forEach(shake);
        shaken.push(...fresh);
        const first = wrong.find((el) => el.matches(FOCUSABLE) || el.querySelector(FOCUSABLE));
        focusing = true;
        (first?.matches(FOCUSABLE) ? first : first?.querySelector<HTMLElement>(FOCUSABLE))?.focus();
        focusing = false;
      }
      if (later.length > 0) look(later, wait);
      else movedOn.abort();
    }, wait - waited);
  };
  look(LOOKS);
}
