import { useEffect, useLayoutEffect, type RefObject } from "react";
import { motionEffectsOn } from "../hooks/useMotionEffects";

/** How long the window takes to reach its new height. */
export const GROW_MS = 240;

/**
 * A window with steps stays where it is from the first step to the last ([wizard:height]): its top is fixed, its foot
 * goes down when a step needs the room and never comes back up while it is open. `WizardSteps` calls it, so every
 * wizard has it, and `SteadyScreens` a window without a rail; a wizard laid out on a page has no window and is left alone.
 *
 * The height it has reached is `--steady-h`, a floor the CSS (index.css, `[data-steady]`) keeps within the screen.
 */
export function useSteadyWindow(rail: RefObject<HTMLElement | null>, step: string) {
  useLayoutEffect(() => {
    const content = rail.current?.closest<HTMLElement>(".modal-content");
    const dialog = content?.closest<HTMLElement>(".modal-dialog");
    // A form opened inside a window that is already steady is part of it.
    if (!content || !dialog || "steady" in dialog.dataset) return;
    dialog.dataset.steady = "";

    let reached = 0;
    let width = window.innerWidth;
    let growing: Animation | undefined;
    const hold = (height: number) => {
      reached = height;
      content.style.setProperty("--steady-h", `${height}px`);
    };
    const settle = () => {
      growing = undefined;
      delete dialog.dataset.growing;
      measure();
    };
    const measure = () => {
      if (growing) return;
      const now = content.offsetHeight;
      // A turned phone or a resized browser: the words wrap elsewhere, so the height is found again.
      if (window.innerWidth !== width) {
        width = window.innerWidth;
        content.style.removeProperty("--steady-h");
        return hold(content.offsetHeight);
      }
      if (now <= reached) return;
      const from = reached;
      hold(now);
      if (!from || now - from < 2 || !motionEffectsOn() || typeof content.animate !== "function") return;
      dialog.dataset.growing = "";
      growing = content.animate(
        [
          { height: `${from}px`, minHeight: `${from}px` },
          { height: `${now}px`, minHeight: `${now}px` },
        ],
        { duration: GROW_MS, easing: "cubic-bezier(0.2, 0.7, 0.3, 1)" },
      );
      growing.onfinish = settle;
    };

    // It reports before the new height is painted, so the window is never seen jumping to it first.
    const watch = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    watch?.observe(content);
    window.addEventListener("resize", measure);
    return () => {
      watch?.disconnect();
      window.removeEventListener("resize", measure);
      if (growing) growing.onfinish = null;
      growing?.cancel();
      delete dialog.dataset.steady;
      delete dialog.dataset.growing;
      content.style.removeProperty("--steady-h");
    };
  }, [rail]);

  // Each step opens at its top, whatever the one before was scrolled to.
  useEffect(() => {
    const body = rail.current?.closest(".modal-content")?.querySelector(".modal-body");
    if (body) body.scrollTop = 0;
  }, [rail, step]);
}
