import { motionEffectsOn } from "../hooks/useMotionEffects";
import { prefersReducedMotion } from "./reducedMotion";

const STEP_MS = 240;
const STEP_PX = 36;

/**
 * Brings what has just taken another's place in from the side the reader went to: `way` 1 from the right, −1 from the left.
 * With less motion asked for it only fades. Gives back what stops it.
 */
export function slideIn(boxes: readonly Element[], way: number, px = STEP_PX): () => void {
  if (!way || !motionEffectsOn()) return () => {};
  const still = prefersReducedMotion();
  const from = still ? { opacity: 0 } : { opacity: 0, transform: `translateX(${way * px}px)` };
  const to = still ? { opacity: 1 } : { opacity: 1, transform: "none" };
  const slides = boxes.flatMap((box) => (typeof box.animate === "function" ? [box.animate([from, to], { duration: STEP_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" })] : []));
  if (slides.length === 0) return () => {};
  // A dialog's body scrolls: coming in from the side would give it a bar along its foot for a moment.
  const holder = boxes[0].closest<HTMLElement>(".modal-body");
  if (holder) holder.style.overflowX = "hidden";
  const done = () => holder?.style.removeProperty("overflow-x");
  slides[0].onfinish = done;
  return () => {
    slides.forEach((slide) => slide.cancel());
    done();
  };
}

/** What comes after an element on its page or in its window: its own next siblings, or those of the box that holds only it. */
export function whatFollows(el: Element): Element[] {
  let box: Element | null = el;
  while (box && !box.nextElementSibling && !box.parentElement?.matches(".modal-body, main")) box = box.parentElement;
  const after: Element[] = [];
  for (let next = box?.nextElementSibling; next; next = next.nextElementSibling) after.push(next);
  return after;
}
