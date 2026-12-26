import { useLayoutEffect, useRef, type ReactNode } from "react";
import { motionEffectsOn } from "../hooks/useMotionEffects";
import { prefersReducedMotion } from "./reducedMotion";
import { StepContext } from "./stepContext";

const STEP_MS = 240;
const STEP_PX = 36;
/** Words between two arrows have no room for more. */
const INLINE_PX = 12;

/**
 * What a ‹ › steps through (a month's figures, its calendar): forward it comes from the right, back from the left.
 * `at` is the step on show, any number that grows forward. With less motion asked for it only fades.
 */
export function StepSlide({ at, inline = false, className, children }: { at: number; /** Words in a line: the month's name between its arrows. */ inline?: boolean; className?: string; children: ReactNode }) {
  const box = useRef<HTMLElement | null>(null);
  const Box = inline ? "span" : "div";
  const was = useRef(at);

  useLayoutEffect(() => {
    const way = Math.sign(at - was.current);
    was.current = at;
    const el = box.current;
    if (!way || !el || typeof el.animate !== "function" || !motionEffectsOn()) return;
    const from = prefersReducedMotion() ? { opacity: 0 } : { opacity: 0, transform: `translateX(${way * (inline ? INLINE_PX : STEP_PX)}px)` };
    const slide = el.animate([from, prefersReducedMotion() ? { opacity: 1 } : { opacity: 1, transform: "none" }], { duration: STEP_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" });
    // A dialog's body scrolls: coming in from the side would give it a bar along its foot for a moment.
    const holder = el.closest<HTMLElement>(".modal-body");
    if (holder) holder.style.overflowX = "hidden";
    const done = () => holder?.style.removeProperty("overflow-x");
    slide.onfinish = done;
    // A second step before the first is over starts from its own side.
    return () => {
      slide.cancel();
      done();
    };
  }, [at, inline]);

  return (
    <StepContext value={at}>
      <Box ref={(el: HTMLElement | null) => void (box.current = el)} className={inline ? `d-inline-block ${className ?? ""}` : className}>
        {children}
      </Box>
    </StepContext>
  );
}

export default StepSlide;
