import { use, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { ArrivalContext } from "./onArrival";
import { slideIn } from "./slideIn";
import { StepContext } from "./stepContext";

/** Words between two arrows have no room for more. */
const INLINE_PX = 12;

/**
 * What a ‹ › steps through (a month's figures, its calendar): forward it comes from the right, back from the left.
 * `at` is the step on show, any number that grows forward. Only the first one counts its figures up: a press shows the next whole.
 */
export function StepSlide({ at, inline = false, className, children }: { at: number; /** Words in a line: the month's name between its arrows. */ inline?: boolean; className?: string; children: ReactNode }) {
  const box = useRef<HTMLElement | null>(null);
  const Box = inline ? "span" : "div";
  const was = useRef(at);
  const arrives = use(ArrivalContext);
  const [first] = useState(at);
  const [stepped, setStepped] = useState(false);
  if (at !== first && !stepped) setStepped(true);

  useLayoutEffect(() => {
    const way = Math.sign(at - was.current);
    was.current = at;
    // A second step before the first is over starts from its own side.
    return box.current ? slideIn([box.current], way, inline ? INLINE_PX : undefined) : undefined;
  }, [at, inline]);

  return (
    <StepContext value={at}>
      <ArrivalContext value={arrives && !stepped}>
        <Box ref={(el: HTMLElement | null) => void (box.current = el)} className={inline ? `d-inline-block ${className ?? ""}` : className}>
          {children}
        </Box>
      </ArrivalContext>
    </StepContext>
  );
}

export default StepSlide;
