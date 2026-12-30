import { useLayoutEffect, useRef } from "react";
import { slideIn } from "../motion/slideIn";
import { useSteadyWindow } from "./steadyWindow";

/**
 * For a window that goes from one screen to another without a step rail: put first inside `<Modal>`. `step` is the screen it is
 * on and `depth` how far in that is: further in comes from the right, the way back from the left. A title that stays is still.
 */
export function SteadyScreens({ step, depth }: { step: string; depth: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useSteadyWindow(ref, step);
  const was = useRef<{ depth: number; title?: string | null }>({ depth });
  useLayoutEffect(() => {
    const content = ref.current?.closest(".modal-content");
    const title = content?.querySelector(".modal-title");
    const before = was.current;
    was.current = { depth, title: title?.textContent };
    const way = Math.sign(depth - before.depth);
    if (!content || !way) return;
    const boxes = [...content.querySelectorAll(".modal-body > *, .modal-footer > *")];
    if (title && title.textContent !== before.title) boxes.push(title);
    return boxes.length > 0 ? slideIn(boxes, way) : undefined;
  }, [depth]);
  return <span ref={ref} hidden />;
}
